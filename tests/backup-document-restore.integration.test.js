import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { encryptBuffer, decryptBuffer } from "../server/production-features.js";
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { resolveDocumentStorageDirectory, runEncryptedBackup, runEncryptedBackupRestoreDrill } from "../server/backup-manager.js";

test("production document path matches the encrypted document store and explicit overrides win",()=>{
 assert.equal(resolveDocumentStorageDirectory({NODE_ENV:"production"}),"/data/secureid-documents");
 assert.equal(resolveDocumentStorageDirectory({NODE_ENV:"production",RAILWAY_VOLUME_MOUNT_PATH:"/data"}),path.join("/data","secureid-documents"));
 assert.equal(resolveDocumentStorageDirectory({NODE_ENV:"production",DOCUMENT_STORAGE_PATH:"/custom/docs",RAILWAY_VOLUME_MOUNT_PATH:"/data"}),"/custom/docs");
 assert.equal(resolveDocumentStorageDirectory({NODE_ENV:"test"}),"./data/secureid-documents");
});

test("encrypted backup includes document blobs and isolated restore verifies the same files",()=>{
 const root=mkdtempSync(path.join(tmpdir(),"secureid-backup-document-test-"));
 const dbPath=path.join(root,"secureid.sqlite"),backupDir=path.join(root,"backups"),documentDir=path.join(root,"secureid-documents");
 const keys=["DATABASE_PATH","BACKUP_DIR","DOCUMENT_STORAGE_PATH","BACKUP_ENCRYPTION_KEY","RAILWAY_VOLUME_MOUNT_PATH","NODE_ENV"];
 const previous=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
 try{
  const documentId=randomUUID();
  const documentKey=randomBytes(32);
  const originalDocument=Buffer.from("SecureID restored document decryption verification");
  mkdirSync(documentDir,{recursive:true});
  const documentPath=path.join(documentDir,documentId+".json");
  const db=new DatabaseSync(dbPath);
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL); INSERT INTO users VALUES('owner','owner@example.test'); CREATE TABLE secure_documents(id TEXT PRIMARY KEY,user_id TEXT,deleted_at INTEGER,encrypted_path TEXT);");
  db.prepare("INSERT INTO secure_documents(id,user_id,deleted_at,encrypted_path) VALUES(?,?,NULL,?)").run(documentId,"owner",documentPath);
  db.close();
  writeFileSync(documentPath,JSON.stringify(encryptBuffer(originalDocument,documentKey)),{mode:0o600});
  process.env.DATABASE_PATH=dbPath;
  process.env.BACKUP_DIR=backupDir;
  process.env.DOCUMENT_STORAGE_PATH=documentDir;
  process.env.BACKUP_ENCRYPTION_KEY=randomBytes(32).toString("base64");
  process.env.NODE_ENV="test";
  delete process.env.RAILWAY_VOLUME_MOUNT_PATH;
  const backup=runEncryptedBackup();
  assert.equal(backup.documentCount,1);
  assert.equal(backup.databaseDocumentRecordCount,1);
  assert.equal(backup.documentStorageReconciled,true);
  const offsiteArtifact=path.join(root,"downloaded-offsite-artifact.backup.json");
  copyFileSync(backup.file,offsiteArtifact);
  const recoveredDb=path.join(root,"recovered.sqlite");
  const recoveredDocuments=path.join(root,"recovered-documents");
  const restore=spawnSync(process.execPath,[path.resolve("scripts/secure-restore.mjs"),offsiteArtifact],{
   encoding:"utf8",
   env:{...process.env,DATABASE_PATH:recoveredDb,DOCUMENT_STORAGE_PATH:recoveredDocuments}
  });
  assert.equal(restore.status,0,restore.stderr);
  const recovered=new DatabaseSync(recoveredDb,{readOnly:true});
  try{
   const restoredPath=recovered.prepare("SELECT encrypted_path FROM secure_documents WHERE id=? AND deleted_at IS NULL").get(documentId).encrypted_path;
   assert.equal(restoredPath,path.join(recoveredDocuments,documentId+".json"));
   assert.equal(existsSync(restoredPath),true);
   const restoredPayload=JSON.parse(readFileSync(restoredPath,"utf8"));
   assert.deepEqual(decryptBuffer(restoredPayload,documentKey),originalDocument);
   const tamperedPayload={...restoredPayload};
   const tamperedBytes=Buffer.from(tamperedPayload.data,"base64");
   tamperedBytes[0]^=0x01;
   tamperedPayload.data=tamperedBytes.toString("base64");
   assert.throws(()=>decryptBuffer(tamperedPayload,documentKey));
  }finally{recovered.close();}
  const drill=runEncryptedBackupRestoreDrill(offsiteArtifact);
  assert.equal(drill.databaseIntegrity,"ok");
  assert.equal(drill.sourceDatabaseDocumentRecordCount,1);
  assert.equal(drill.sourceDocumentCount,1);
  assert.equal(drill.restoredDatabaseDocumentRecordCount,1);
  assert.equal(drill.restoredDocumentCount,1);
  assert.equal(drill.documentStorageReconciled,true);
  assert.equal(drill.recordToBlobMappingVerified,true);
  assert.equal(drill.documentRestoreVerified,true);
  assert.equal(drill.documentRestoreStatus,"verified");
 }finally{
  for(const key of keys){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}
  rmSync(root,{recursive:true,force:true});
 }
});

test("restore drill rejects equal-count document blobs that do not map to active database record IDs",()=>{
 const root=mkdtempSync(path.join(tmpdir(),"secureid-backup-mapping-test-"));
 const dbPath=path.join(root,"secureid.sqlite"),backupDir=path.join(root,"backups"),documentDir=path.join(root,"secureid-documents");
 const keys=["DATABASE_PATH","BACKUP_DIR","DOCUMENT_STORAGE_PATH","BACKUP_ENCRYPTION_KEY","RAILWAY_VOLUME_MOUNT_PATH","NODE_ENV"];
 const previous=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
 try{
  const recordId=randomUUID(),blobId=randomUUID();
  mkdirSync(documentDir,{recursive:true});
  const db=new DatabaseSync(dbPath);
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL); INSERT INTO users VALUES('owner','owner@example.test'); CREATE TABLE secure_documents(id TEXT PRIMARY KEY,user_id TEXT,deleted_at INTEGER,encrypted_path TEXT);");
  db.prepare("INSERT INTO secure_documents(id,user_id,deleted_at,encrypted_path) VALUES(?,?,NULL,?)").run(recordId,"owner",path.join(documentDir,recordId+".json"));
  db.close();
  writeFileSync(path.join(documentDir,blobId+".json"),JSON.stringify({version:1,ciphertext:"orphaned-document"}),{mode:0o600});
  process.env.DATABASE_PATH=dbPath;
  process.env.BACKUP_DIR=backupDir;
  process.env.DOCUMENT_STORAGE_PATH=documentDir;
  process.env.BACKUP_ENCRYPTION_KEY=randomBytes(32).toString("base64");
  process.env.NODE_ENV="test";
  delete process.env.RAILWAY_VOLUME_MOUNT_PATH;
  const backup=runEncryptedBackup();
  assert.equal(backup.documentCount,1);
  assert.equal(backup.databaseDocumentRecordCount,1);
  const artifact=path.join(root,"downloaded-offsite-artifact.backup.json");
  copyFileSync(backup.file,artifact);
  assert.throws(()=>runEncryptedBackupRestoreDrill(artifact),/record-to-blob mapping=false/);
 }finally{
  for(const key of keys){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}
  rmSync(root,{recursive:true,force:true});
 }
});


test("empty production backup reports document recovery as not exercised instead of verified",()=>{
 const root=mkdtempSync(path.join(tmpdir(),"secureid-empty-backup-drill-"));
 const dbPath=path.join(root,"secureid.sqlite"),backupDir=path.join(root,"backups"),documentDir=path.join(root,"secureid-documents");
 const keys=["DATABASE_PATH","BACKUP_DIR","DOCUMENT_STORAGE_PATH","BACKUP_ENCRYPTION_KEY","RAILWAY_VOLUME_MOUNT_PATH","NODE_ENV"];
 const previous=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
 try{
  mkdirSync(documentDir,{recursive:true});
  const db=new DatabaseSync(dbPath);
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL); INSERT INTO users VALUES('owner','owner@example.test'); CREATE TABLE secure_documents(id TEXT PRIMARY KEY,user_id TEXT,deleted_at INTEGER,encrypted_path TEXT);");
  db.close();
  process.env.DATABASE_PATH=dbPath;
  process.env.BACKUP_DIR=backupDir;
  process.env.DOCUMENT_STORAGE_PATH=documentDir;
  process.env.BACKUP_ENCRYPTION_KEY=randomBytes(32).toString("base64");
  process.env.NODE_ENV="test";
  delete process.env.RAILWAY_VOLUME_MOUNT_PATH;
  const backup=runEncryptedBackup();
  const drill=runEncryptedBackupRestoreDrill(backup.file);
  assert.equal(drill.success,true);
  assert.equal(drill.databaseIntegrity,"ok");
  assert.equal(drill.documentStorageReconciled,true);
  assert.equal(drill.sourceDocumentCount,0);
  assert.equal(drill.documentRestoreVerified,false);
  assert.equal(drill.documentRestoreStatus,"not_exercised_no_active_documents");
 }finally{
  for(const key of keys){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}
  rmSync(root,{recursive:true,force:true});
 }
});
