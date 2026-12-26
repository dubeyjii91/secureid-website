import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { DatabaseSync } from "node:sqlite";
import { registerInstitutionReports } from "../server/institution-reports.js";

test("admission CSV report is institution-admin-only, tenant-scoped and excludes encrypted application payloads", async t => {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL);
    CREATE TABLE institution_memberships(id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,user_id TEXT NOT NULL,role TEXT NOT NULL,status TEXT NOT NULL);
    CREATE TABLE institution_subscriptions(institution_id TEXT PRIMARY KEY,features_json TEXT,status TEXT);
    CREATE TABLE institution_admission_requests(id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,student_user_id TEXT NOT NULL,encrypted_application TEXT NOT NULL,status TEXT NOT NULL,review_note TEXT,consent_version TEXT NOT NULL,consented_at TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE institution_operations_audit(id TEXT PRIMARY KEY,institution_id TEXT,actor_user_id TEXT,action TEXT,entity_type TEXT,entity_id TEXT,details_json TEXT,created_at TEXT);
    INSERT INTO users VALUES('admin','admin@example.test'),('student-a','student-a@example.test'),('student-b','student-b@example.test');
    INSERT INTO institution_memberships VALUES('m1','college-a','admin','institution_admin','active'),('m2','college-a','student-a','student','active'),('m3','college-b','admin','institution_admin','active');
    INSERT INTO institution_subscriptions VALUES('college-a','["student_management"]','active'),('college-b','["student_management"]','active');
    INSERT INTO institution_admission_requests VALUES
      ('req-a','college-a','student-a','encrypted-secret-a','approved','Verified documents','student-admission-v1','2026-12-01T10:00:00.000Z','2026-12-01T10:00:00.000Z','2026-12-02T10:00:00.000Z'),
      ('req-b','college-b','student-b','encrypted-secret-b','submitted',NULL,'student-admission-v1','2026-12-03T10:00:00.000Z','2026-12-03T10:00:00.000Z','2026-12-03T10:00:00.000Z');
  `);
  const app=express();
  app.use((req,res,next)=>{req.user={id:req.get("x-user")||""};next();});
  const requireAuth=(req,res,next)=>req.user.id?next():res.status(401).end();
  const getInstitutionMembership=(userId,institutionId)=>database.prepare("SELECT role,status FROM institution_memberships WHERE user_id=? AND institution_id=?").get(userId,institutionId)||null;
  const hasInstitutionFeature=(institutionId,feature)=>feature==="student_management" && Boolean(database.prepare("SELECT 1 FROM institution_subscriptions WHERE institution_id=? AND status='active' AND features_json LIKE '%student_management%'").get(institutionId));
  registerInstitutionReports({app,database,requireAuth,requireMfaProduction:(req,res,next)=>next(),getInstitutionMembership,hasInstitutionFeature});
  const server=app.listen(0,"127.0.0.1"); await new Promise(resolve=>server.once("listening",resolve));
  const request=(user,path)=>fetch("http://127.0.0.1:"+server.address().port+path,{headers:{"x-user":user}});
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));database.close();});
  let response=await request("student-a","/api/institutions/college-a/reports/admissions.csv");
  assert.equal(response.status,403);
  response=await request("admin","/api/institutions/college-a/reports/admissions.csv");
  assert.equal(response.status,200);
  assert.equal(response.headers.get("cache-control"),"private, no-store");
  assert.match(response.headers.get("content-disposition"),/secureid-admissions-/);
  const csv=await response.text();
  assert.match(csv,/request_id/);
  assert.match(csv,/req-a/);
  assert.match(csv,/student-a@example.test/);
  assert.match(csv,/approved/);
  assert.doesNotMatch(csv,/req-b|student-b@example.test|encrypted-secret/);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM institution_operations_audit WHERE action='report_exported' AND institution_id='college-a'").get().n,1);
  response=await request("admin","/api/institutions/college-b/reports/admissions.csv");
  assert.equal(response.status,200);
  assert.match(await response.text(),/req-b/);
});
