import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { DatabaseSync } from "node:sqlite";
import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { registerScholarshipTracker } from "../server/scholarship-tracker.js";

function seal(value, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return { iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") };
}
function open(payload, key) {
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(payload.iv, "base64"));
  decipher.setAuthTag(Buffer.from(payload.tag, "base64"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(payload.data, "base64")), decipher.final()]).toString("utf8"));
}

test("scholarship tracker requires consent and MFA, encrypts references and scopes records to their owner", async t => {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE); INSERT INTO users VALUES('student-a','a@example.test'),('student-b','b@example.test');");
  const key = randomBytes(32);
  const app = express();
  app.use(express.json());
  app.use((req,res,next) => { req.user = { id: req.get("x-user") || "", mfaVerified: req.get("x-mfa") !== "false" }; next(); });
  const requireAuth = (req,res,next) => req.user.id ? next() : res.status(401).json({success:false});
  const requireMfaProduction = (req,res,next) => req.user.mfaVerified ? next() : res.status(403).json({success:false});
  registerScholarshipTracker({
    app, database, requireAuth, requireMfaProduction,
    enforceSameOrigin: (_req,_res,next) => next(),
    encrypt: value => seal(value,key), decrypt: value => open(value,key)
  });
  app.use((error,req,res,next) => res.status(500).json({success:false,message:error.message}));
  const server = app.listen(0,"127.0.0.1");
  await new Promise(resolve => server.once("listening",resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); database.close(); });
  const base = "http://127.0.0.1:" + server.address().port;
  const request = (user,path,options={}) => fetch(base+path,{...options,headers:{"content-type":"application/json","x-user":user,...(options.headers||{})}});
  const details = {
    scheme:"PM-USP CSSS", portalUrl:"https://scholarships.gov.in/Students",
    academicYear:"2026-2027", applicationReference:"ACK-PRIVATE-123",
    submittedAt:"2026-12-14", status:"submitted", notes:"Submitted on official portal", consent:true
  };

  let response = await request("student-a","/api/scholarships/applications",{headers:{"x-mfa":"false"}});
  assert.equal(response.status,403);
  response = await request("student-a","/api/scholarships/applications",{method:"POST",body:JSON.stringify({...details,consent:false})});
  assert.equal(response.status,400);
  response = await request("student-a","/api/scholarships/applications",{method:"POST",body:JSON.stringify({...details,portalUrl:"javascript:alert(1)"})});
  assert.equal(response.status,400);

  response = await request("student-a","/api/scholarships/applications",{method:"POST",body:JSON.stringify(details)});
  assert.equal(response.status,201,await response.clone().text());
  const created = (await response.json()).application;
  assert.equal(created.statusReportedBy,"you");
  const stored = database.prepare("SELECT encrypted_details FROM scholarship_application_records WHERE id=?").get(created.id);
  assert.ok(stored);
  assert.equal(stored.encrypted_details.includes("ACK-PRIVATE-123"),false);
  assert.equal(open(JSON.parse(stored.encrypted_details),key).applicationReference,"ACK-PRIVATE-123");

  response = await request("student-b","/api/scholarships/applications");
  assert.equal((await response.json()).applications.length,0);
  response = await request("student-b","/api/scholarships/applications/"+created.id,{method:"PATCH",body:JSON.stringify({status:"approved"})});
  assert.equal(response.status,404);

  response = await request("student-a","/api/scholarships/applications/"+created.id,{method:"PATCH",body:JSON.stringify({status:"under_review"})});
  assert.equal(response.status,200);
  assert.equal((await response.json()).application.status,"under_review");
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM scholarship_application_audit WHERE record_id=? AND action='status_changed'").get(created.id).n,1);

  response = await request("student-a","/api/scholarships/applications/"+created.id,{method:"DELETE"});
  assert.equal(response.status,200);
  assert.equal(database.prepare("SELECT status FROM scholarship_application_records WHERE id=?").get(created.id).status,"withdrawn");
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM scholarship_application_audit WHERE record_id=? AND action='withdrawn'").get(created.id).n,1);

  response = await request("student-a","/api/scholarships/applications");
  const mine = (await response.json()).applications;
  assert.equal(mine.length,1);
  assert.equal(mine[0].status,"withdrawn");
  assert.equal(mine[0].applicationReference,"ACK-PRIVATE-123");
});
