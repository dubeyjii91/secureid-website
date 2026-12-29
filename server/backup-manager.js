import { DatabaseSync } from "node:sqlite";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { createCipheriv, createDecipheriv, randomBytes, createHash } from "node:crypto";
import { chmodSync, closeSync, createReadStream, existsSync, fstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isDocumentObjectStorageEnabled, readEncryptedDocument } from "./document-object-storage.js";

function backupAlertConfiguration(){
  const resendConfigured=Boolean(process.env.RESEND_API_KEY?.trim());
  const brevoConfigured=Boolean(process.env.BREVO_API_KEY?.trim());
  const smtpConfigured=Boolean(process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim() && Number(process.env.SMTP_PORT || 587)>0);
  return {
    recipientConfigured:Boolean(process.env.SECURITY_ALERT_EMAIL?.trim()),
    senderConfigured:Boolean(process.env.OTP_FROM_EMAIL?.trim()),
    providerConfigured:resendConfigured || brevoConfigured || smtpConfigured,
    provider:brevoConfigured ? "brevo" : resendConfigured ? "resend" : smtpConfigured ? "smtp" : null
  };
}
function isBackupAlertingConfigured(){ const config=backupAlertConfiguration(); return config.recipientConfigured && config.senderConfigured && config.providerConfigured; }

export function resolveDocumentStorageDirectory(env=process.env){
  const explicit=String(env.DOCUMENT_STORAGE_PATH||"").trim();
  if(explicit)return explicit;
  const volume=String(env.RAILWAY_VOLUME_MOUNT_PATH||"").trim();
  if(volume)return path.join(volume,"secureid-documents");
  return env.NODE_ENV==="production" ? "/data/secureid-documents" : "./data/secureid-documents";
}

function restoredDocumentMatches(directory,name,expectedSha256){
  // Open once, then validate and read through the same descriptor. This avoids
  // a path-based stat/read TOCTOU window if the directory entry is replaced.
  let descriptor;
  try{
    descriptor=openSync(path.join(directory,name),"r");
    if(!fstatSync(descriptor).isFile())return false;
    return createHash("sha256").update(readFileSync(descriptor)).digest("hex")===expectedSha256;
  }catch{
    return false;
  }finally{
    if(descriptor!==undefined)closeSync(descriptor);
  }
}

function countBackupDocuments(filename){
  const payload=JSON.parse(readFileSync(filename,"utf8"));
  const decipher=createDecipheriv("aes-256-gcm",backupKey(),Buffer.from(payload.iv,"base64"));
  decipher.setAuthTag(Buffer.from(payload.tag,"base64"));
  const plaintext=Buffer.concat([decipher.update(Buffer.from(payload.data,"base64")),decipher.final()]);
  const actualHash=createHash("sha256").update(plaintext).digest("hex");
  if(actualHash!==payload.sha256)throw new Error("Encrypted backup checksum validation failed.");
  const content=JSON.parse(plaintext.toString("utf8"));
  const documents=Array.isArray(content.documents)?content.documents:[];
  const names=new Set();
  const documentDigests=documents.map(document=>{
    const name=String(document?.name||"");
    if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.json$/i.test(name) ||
       typeof document?.data!=="string" ||
       Buffer.from(document.data,"base64").toString("base64")!==document.data ||
       names.has(name)){
      throw new Error("Encrypted backup contains an invalid document entry.");
    }
    names.add(name);
    return {name,sha256:createHash("sha256").update(Buffer.from(document.data,"base64")).digest("hex")};
  });
  return {documentCount:documents.length,databaseDocumentRecordCount:Number(content.databaseDocumentRecordCount||0),documents:documentDigests};
}

let status = { enabled:false, lastRunAt:null, lastSuccessAt:null, lastError:null, lastFile:null, alertingConfigured:isBackupAlertingConfigured() };

async function sendBackupAlert(subject, text){
  const to=process.env.SECURITY_ALERT_EMAIL || "";
  const from=process.env.OTP_FROM_EMAIL || "";
  const fromName=(process.env.OTP_FROM_NAME || "SecureID").trim() || "SecureID";
  if(!to || !from) return;
  try{
    if(process.env.BREVO_API_KEY?.trim()){
      const response=await fetch("https://api.brevo.com/v3/smtp/email",{
        method:"POST",
        headers:{"api-key":process.env.BREVO_API_KEY,"Content-Type":"application/json"},
        body:JSON.stringify({sender:{name:fromName,email:from},to:[{email:to}],subject,textContent:text})
      });
      if(!response.ok) console.error(JSON.stringify({level:"error",event:"backup_alert_email_failed",provider:"brevo",status:response.status}));
      return;
    }
    if(process.env.RESEND_API_KEY?.trim()){
      const response=await fetch("https://api.resend.com/emails",{
        method:"POST",
        headers:{Authorization:"Bearer "+process.env.RESEND_API_KEY,"Content-Type":"application/json"},
        body:JSON.stringify({from:fromName+" <"+from+">",to:[to],subject,text})
      });
      if(!response.ok) console.error(JSON.stringify({level:"error",event:"backup_alert_email_failed",provider:"resend",status:response.status}));
      return;
    }
    if(process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim()){
      const nodemailer=(await import("nodemailer")).default;
      const configuredPort=Number(process.env.SMTP_PORT || 587);
      const port=configuredPort===2525 ? 587 : configuredPort;
      const transport=nodemailer.createTransport({
        host:process.env.SMTP_HOST,
        port,
        secure:String(process.env.SMTP_SECURE || (port===465 ? "true" : "false")).toLowerCase()==="true",
        auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS},
        connectionTimeout:10000,
        greetingTimeout:10000,
        socketTimeout:15000
      });
      await transport.sendMail({from:fromName+" <"+from+">",to,subject,text});
      transport.close();
      return;
    }
    console.error(JSON.stringify({level:"error",event:"backup_alert_email_failed",reason:"no_provider_configured"}));
  }catch(error){
    console.error(JSON.stringify({level:"error",event:"backup_alert_email_failed",reason:error?.name||"NetworkError"}));
  }
}


function backupKey(){
  const raw=process.env.BACKUP_ENCRYPTION_KEY || "";
  const key=Buffer.from(raw,"base64");
  if(key.length!==32) throw new Error("BACKUP_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  return key;
}

export function runEncryptedBackup(documentOverrides=null){
  const dbPath=process.env.DATABASE_PATH || "./data/secureid.sqlite";
  const backupDir=process.env.BACKUP_DIR || (process.env.RAILWAY_VOLUME_MOUNT_PATH ? path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH,"secureid-backups") : "./data/backups");
  const documentDir=resolveDocumentStorageDirectory();
  const key=backupKey();
  if(!existsSync(dbPath)) throw new Error("DATABASE_PATH does not exist.");
  mkdirSync(backupDir,{recursive:true});
  const stamp=new Date().toISOString().replace(/[:.]/g,"-");
  const snapshotDir=mkdtempSync(path.join(backupDir,".secureid-snapshot-"));
  const tmp=path.join(snapshotDir,"snapshot.sqlite");
  const out=path.resolve(backupDir,"secureid-"+stamp+".backup.json");
  try{
    const db=new DatabaseSync(dbPath,{timeout:5000});
    try{
      // VACUUM INTO creates a plaintext SQLite snapshot. Apply a restrictive
      // process umask before creation, then enforce owner-only permissions before reading it.
      const previousUmask=process.umask(0o077);
      try{ db.exec("PRAGMA wal_checkpoint(PASSIVE); VACUUM INTO '"+tmp.replaceAll("'","''")+"'"); }
      finally{ process.umask(previousUmask); }
    }finally{ db.close(); }
    chmodSync(tmp,0o600);
    const databaseBytes=readFileSync(tmp);
    const documents=documentOverrides instanceof Map
      ? [...documentOverrides.entries()].map(([name,data])=>({name,data:Buffer.from(data).toString("base64")}))
      : existsSync(documentDir)
        ? readdirSync(documentDir,{withFileTypes:true})
            .filter(entry=>entry.isFile() && entry.name.endsWith(".json") && entry.name.slice(0,-5).split("-").map(part=>part.length).join("-")==="8-4-4-4-12" && /^[a-f0-9-]+$/i.test(entry.name.slice(0,-5)))
            .map(entry=>({name:entry.name,data:readFileSync(path.join(documentDir,entry.name)).toString("base64")}))
        : [];
    const snapshotDb=new DatabaseSync(tmp,{readOnly:true});
    let databaseDocumentRecordCount=0;
    let documentStorageReconciled=true;
    try{
      const hasDocumentsTable=snapshotDb.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='secure_documents'").get();
      if(hasDocumentsTable){
        const activeRecords=snapshotDb.prepare("SELECT id,encrypted_path FROM secure_documents WHERE deleted_at IS NULL").all();
        databaseDocumentRecordCount=activeRecords.length;
        const backupNames=new Set();
        for(const document of documents){
          const normalizedName=String(document.name||"").toLowerCase();
          if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\\.json$/.test(normalizedName) || backupNames.has(normalizedName)){
            throw new Error("Encrypted backup contains an invalid or duplicate document blob name.");
          }
          backupNames.add(normalizedName);
        }
        const recordNames=new Set();
        for(const record of activeRecords){
          const id=String(record.id||"").toLowerCase();
          const storedName=path.basename(String(record.encrypted_path||"")).toLowerCase();
          const expectedName=id+".json";
          if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id) ||
             storedName!==expectedName || !backupNames.has(expectedName) || recordNames.has(expectedName)){
            throw new Error("Active document record-to-blob mapping is incomplete; encrypted backup was stopped.");
          }
          recordNames.add(expectedName);
        }
        if(recordNames.size!==backupNames.size || [...backupNames].some(name=>!recordNames.has(name))){
          throw new Error("Encrypted backup contains orphaned blobs or is missing active document blobs; record-to-blob mapping is incomplete.");
        }
        documentStorageReconciled=true;
      }
    }finally{snapshotDb.close();}
    const plaintext=Buffer.from(JSON.stringify({
      version:2,
      database:databaseBytes.toString("base64"),
      documents,
      databaseDocumentRecordCount
    }),"utf8");
    const iv=randomBytes(12);
    const cipher=createCipheriv("aes-256-gcm",key,iv);
    const ciphertext=Buffer.concat([cipher.update(plaintext),cipher.final()]);
    const tag=cipher.getAuthTag();
    const payload={version:2,createdAt:new Date().toISOString(),sha256:createHash("sha256").update(plaintext).digest("hex"),iv:iv.toString("base64"),tag:tag.toString("base64"),data:ciphertext.toString("base64")};
    writeFileSync(out,JSON.stringify(payload),{encoding:"utf8",mode:0o600,flag:"wx"});
    const configuredRetention=Number(process.env.BACKUP_RETENTION_COUNT||7);
    // Invalid values must never coerce to NaN: Array.slice(NaN) is slice(0),
    // which would otherwise delete every existing backup during retention cleanup.
    const retention=Number.isSafeInteger(configuredRetention) && configuredRetention>=1 && configuredRetention<=1000
      ? configuredRetention
      : 7;
    const files=readdirSync(backupDir).filter(name=>name.endsWith(".backup.json")).map(name=>({name,mtime:statSync(path.join(backupDir,name)).mtimeMs})).sort((a,b)=>b.mtime-a.mtime);
    for(const file of files.slice(retention)) rmSync(path.join(backupDir,file.name),{force:true});
    status={enabled:true,lastRunAt:Date.now(),lastSuccessAt:Date.now(),lastError:null,lastFile:out,alertingConfigured:isBackupAlertingConfigured()};
    return {success:true,file:out,bytes:plaintext.length,sha256:payload.sha256,documentCount:documents.length,databaseDocumentRecordCount,documentStorageReconciled};
  }catch(error){
    status={...status,enabled:true,lastRunAt:Date.now(),lastError:String(error?.message||error),alertingConfigured:isBackupAlertingConfigured()};
    void sendBackupAlert("SecureID encrypted backup failed","An automatic SecureID encrypted backup failed at "+new Date().toISOString()+". Review the production logs and backup status immediately.");
    throw error;
  }finally{
    // Keep every failure path—including VACUUM, chmod, and document reads—from
    // leaving a plaintext SQLite snapshot on persistent storage.
    rmSync(snapshotDir,{recursive:true,force:true});
  }
}

export async function runEncryptedBackupWithObjectStorage(){
  if(!isDocumentObjectStorageEnabled()) return runEncryptedBackup();
  const dbPath=process.env.DATABASE_PATH || "./data/secureid.sqlite";
  const db=new DatabaseSync(dbPath,{readOnly:true,timeout:5000});
  let rows=[];
  try{
    const hasDocumentsTable=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='secure_documents'").get();
    if(hasDocumentsTable) rows=db.prepare("SELECT id,encrypted_path FROM secure_documents WHERE deleted_at IS NULL").all();
  }finally{db.close();}
  const documentOverrides=new Map();
  for(const row of rows){
    const storedPath=String(row.encrypted_path||"");
    const name=path.basename(storedPath);
    if(!storedPath || name.toLowerCase()!==String(row.id||"").toLowerCase()+".json"){
      throw new Error("Active document has an invalid local storage mapping; encrypted backup was stopped.");
    }
    const encrypted=await readEncryptedDocument(storedPath);
    documentOverrides.set(name,Buffer.from(encrypted,"utf8"));
  }
  return runEncryptedBackup(documentOverrides);
}

export function runEncryptedBackupRestoreDrill(backupPathOverride=null){
  const backupDir=process.env.BACKUP_DIR || (process.env.RAILWAY_VOLUME_MOUNT_PATH ? path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH,"secureid-backups") : "./data/backups");
  if(!backupPathOverride && !existsSync(backupDir)) throw new Error("Encrypted backup directory does not exist.");
  const candidates=existsSync(backupDir) ? readdirSync(backupDir)
    .filter(name=>/^secureid-.*\.backup\.json$/.test(name))
    .map(name=>({name,fullPath:path.join(backupDir,name),mtime:statSync(path.join(backupDir,name)).mtimeMs}))
    .sort((a,b)=>b.mtime-a.mtime) : [];
  if(!backupPathOverride && !candidates.length) throw new Error("No encrypted production backup is available for the restore drill.");
  const backup=backupPathOverride
    ? {name:path.basename(backupPathOverride),fullPath:path.resolve(backupPathOverride),mtime:statSync(backupPathOverride).mtimeMs}
    : candidates[0];
  if(!statSync(backup.fullPath).isFile()) throw new Error("Restore drill input must be a regular backup file.");
  const sourceCounts=countBackupDocuments(backup.fullPath);
  const sourceDocumentCount=sourceCounts.documentCount;
  const sourceDatabaseDocumentRecordCount=sourceCounts.databaseDocumentRecordCount;
  const tempRoot=mkdtempSync(path.join(tmpdir(),"secureid-restore-drill-"));
  const restoredDb=path.join(tempRoot,"restored.sqlite");
  const restoredDocuments=path.join(tempRoot,"documents");
  const restoreScript=path.resolve(process.cwd(),"scripts/secure-restore.mjs");
  try{
    const result=spawnSync(process.execPath,[restoreScript,backup.fullPath],{
      encoding:"utf8",
      timeout:120000,
      maxBuffer:1024*1024,
      env:{...process.env,DATABASE_PATH:restoredDb,DOCUMENT_STORAGE_PATH:restoredDocuments}
    });
    if(result.error) throw new Error("Isolated restore command failed: "+result.error.name);
    if(result.status!==0) throw new Error("Isolated restore failed: "+String(result.stderr||"").slice(0,300).replace(/\s+/g," "));
    if(!existsSync(restoredDb)) throw new Error("Isolated restore did not create a database.");
    const restored=new DatabaseSync(restoredDb,{readOnly:true});
    let tableCount=0;
    let restoredDatabaseDocumentRecordCount=0;
    let restoredDocumentRecords=[];
    try{
      const integrity=restored.prepare("PRAGMA integrity_check").all();
      if(integrity.length!==1 || integrity[0].integrity_check!=="ok") throw new Error("Restored database failed SQLite integrity_check.");
      const tables=restored.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row=>row.name);
      if(!tables.includes("users")) throw new Error("Restored database is missing the users table.");
      tableCount=tables.length;
      if(tables.includes("secure_documents")){
        restoredDocumentRecords=restored.prepare("SELECT id,encrypted_path FROM secure_documents WHERE deleted_at IS NULL").all();
        restoredDatabaseDocumentRecordCount=restoredDocumentRecords.length;
      }
    }finally{ restored.close(); }
    const restoredDocumentNames=existsSync(restoredDocuments)
      ? readdirSync(restoredDocuments).filter(name=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.json$/i.test(name))
      : [];
    const restoredDocumentCount=restoredDocumentNames.length;
    const restoredDocumentBytesMatch=sourceCounts.documents.every(({name,sha256})=>{
      return restoredDocumentMatches(restoredDocuments,name,sha256);
    });
    // Counts alone can hide a swapped/orphaned file. Prove a one-to-one mapping:
    // each active secure_documents.id must resolve to its exact <id>.json blob,
    // and every restored blob must be referenced by exactly one active row.
    const sourceDigestNames=new Set(sourceCounts.documents.map(({name})=>name.toLowerCase()));
    const mappedNames=new Set();
    const recordToBlobMappingVerified=restoredDocumentRecords.length===restoredDocumentCount &&
      restoredDocumentRecords.every(record=>{
        const id=String(record.id||"").toLowerCase();
        const expectedName=id+".json";
        const storedName=path.basename(String(record.encrypted_path||"")).toLowerCase();
        if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id) ||
           storedName!==expectedName || !sourceDigestNames.has(expectedName) || mappedNames.has(expectedName)) return false;
        mappedNames.add(expectedName);
        return true;
      }) && sourceDigestNames.size===mappedNames.size &&
      [...sourceDigestNames].every(name=>mappedNames.has(name));
    const documentStorageReconciled=sourceDatabaseDocumentRecordCount===sourceDocumentCount &&
      restoredDatabaseDocumentRecordCount===restoredDocumentCount &&
      restoredDocumentCount===sourceDocumentCount && restoredDocumentBytesMatch && recordToBlobMappingVerified;
    const documentRestoreVerified=sourceDocumentCount>0 && documentStorageReconciled && restoredDocumentCount===sourceDocumentCount;
    if(!documentStorageReconciled)throw new Error("Document storage reconciliation failed: backup DB records="+sourceDatabaseDocumentRecordCount+", backup blobs="+sourceDocumentCount+", restored DB records="+restoredDatabaseDocumentRecordCount+", restored blobs="+restoredDocumentCount+", record-to-blob mapping="+recordToBlobMappingVerified+".");
    const documentRestoreStatus=documentRestoreVerified?"verified":"not_exercised_no_active_documents";
    const resultSummary={success:true,backup:path.basename(backup.fullPath),databaseIntegrity:"ok",tableCount,sourceDatabaseDocumentRecordCount,sourceDocumentCount,restoredDatabaseDocumentRecordCount,restoredDocumentCount,documentStorageReconciled,recordToBlobMappingVerified,documentRestoreVerified,documentRestoreStatus,isolated:true};
    console.log(JSON.stringify({level:"info",event:"encrypted_backup_restore_drill_completed",...resultSummary}));
    return resultSummary;
  }finally{
    rmSync(tempRoot,{recursive:true,force:true});
  }
}

export function getBackupStatus(){ return {...status}; }

export function startAutomaticBackup(){
  const configured=Boolean(process.env.BACKUP_ENCRYPTION_KEY);
  status.enabled=configured;
  status.alertingConfigured=isBackupAlertingConfigured();
  console.log(JSON.stringify({level:status.alertingConfigured?"info":"warn",event:"backup_alert_configuration",...backupAlertConfiguration(),fullyConfigured:status.alertingConfigured}));
  if(!configured){
    console.warn(JSON.stringify({level:"warn",event:"encrypted_backup_disabled",reason:"BACKUP_ENCRYPTION_KEY is not configured"}));
    return;
  }
  if(process.env.BACKUP_RESTORE_DRILL==="true"){
    setTimeout(()=>{
      try{ runEncryptedBackupRestoreDrill(); }
      catch(error){ console.error(JSON.stringify({level:"error",event:"encrypted_backup_restore_drill_failed",errorType:error?.name||"Error",reason:String(error?.message||"unknown").slice(0,300)})); }
    },20_000).unref();
  }
  const intervalHours=Math.max(1,Number(process.env.BACKUP_INTERVAL_HOURS||24));
  let automaticBackupRunning=false;
  const run=async()=>{
    if(automaticBackupRunning){
      console.warn(JSON.stringify({level:"warn",event:"encrypted_backup_skipped",reason:"previous_backup_still_running"}));
      return;
    }
    automaticBackupRunning=true;
    try{
      const result=await runEncryptedBackupWithObjectStorage();
      console.log(JSON.stringify({level:result.documentStorageReconciled?"info":"warn",event:"encrypted_backup_completed",file:status.lastFile,documentCount:result.documentCount,databaseDocumentRecordCount:result.databaseDocumentRecordCount,documentStorageReconciled:result.documentStorageReconciled}));
    }catch(error){
      console.error(JSON.stringify({level:"error",event:"encrypted_backup_failed",errorType:error?.name||"Error"}));
    }finally{automaticBackupRunning=false;}
  };
  // Create a verified encrypted backup shortly after startup so a new deployment
  // does not remain without a recovery point for the first five minutes.
  setTimeout(run,10_000).unref();
  setInterval(run,intervalHours*60*60*1000).unref();
}


// Return metadata for the newest encrypted artifact without exposing its storage path.
// Hash the exact file bytes as a stream so callers can verify the downloaded copy
// without loading a potentially large document archive into memory.
export async function getLatestEncryptedBackup(requestedFileName){
  const backupDir=path.resolve(process.env.BACKUP_DIR || (process.env.RAILWAY_VOLUME_MOUNT_PATH ? path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH,"secureid-backups") : "./data/backups"));
  if(!existsSync(backupDir)) throw new Error("Encrypted backup directory does not exist.");
  const candidates=readdirSync(backupDir,{withFileTypes:true})
    .filter(entry=>entry.isFile() && /^secureid-.*\.backup\.json$/.test(entry.name) && (!requestedFileName || entry.name===requestedFileName))
    .map(entry=>({name:entry.name,fullPath:path.join(backupDir,entry.name),mtime:statSync(path.join(backupDir,entry.name)).mtimeMs}))
    .sort((a,b)=>b.mtime-a.mtime);
  if(!candidates.length) throw new Error("No encrypted backup is available for off-platform transfer.");
  const selected=candidates[0];
  const metadata=statSync(selected.fullPath);
  if(!metadata.isFile() || metadata.size<1) throw new Error("Encrypted backup artifact is not a regular non-empty file.");
  if(metadata.size>400*1024*1024) throw new Error("Encrypted backup exceeds the off-site transfer limit.");
  const hash=createHash("sha256");
  for await (const chunk of createReadStream(selected.fullPath)) hash.update(chunk);
  const createdAt=new Date(metadata.mtimeMs).toISOString();
  return {filePath:selected.fullPath,fileName:selected.name,size:metadata.size,sha256:hash.digest("hex"),createdAt};
}
