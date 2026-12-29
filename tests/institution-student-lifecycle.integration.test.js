import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { DatabaseSync } from "node:sqlite";
import { registerInstitutionStudentLifecycle } from "../server/institution-student-lifecycle.js";
import { createStudentLifecycleRepository } from "../server/repositories/student-lifecycle-repository.js";

async function setup(t) {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE);
    CREATE TABLE institutions(id TEXT PRIMARY KEY,name TEXT NOT NULL);
    CREATE TABLE institution_subscriptions(institution_id TEXT PRIMARY KEY,features_json TEXT,status TEXT);
    CREATE TABLE institution_memberships(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,user_id TEXT NOT NULL,
      role TEXT NOT NULL,status TEXT NOT NULL
    );
    INSERT INTO users VALUES
      ('admin','admin@test'),('reviewer','reviewer@test'),('reader','reader@test'),
      ('student-a','student-a@test'),('student-b','student-b@test'),('outsider','outsider@test');
    INSERT INTO institutions VALUES('college-a','College A'),('college-b','College B');
    INSERT INTO institution_subscriptions VALUES
      ('college-a','["student_management"]','active'),
      ('college-b','["student_management"]','active');
    INSERT INTO institution_memberships VALUES
      ('m1','college-a','admin','institution_admin','active'),
      ('m2','college-a','reviewer','reviewer','active'),
      ('m3','college-a','reader','read_only','active'),
      ('m4','college-a','student-a','student','active'),
      ('m5','college-a','student-b','student','active'),
      ('m6','college-b','outsider','institution_admin','active');
  `);

  const app = express();
  app.use(express.json());
  app.use((req,res,next) => {
    req.user = { id: req.get("x-user") || "", mfaVerified: true };
    next();
  });
  const auth = (req,res,next) => req.user.id ? next() : res.status(401).end();
  const pass = (_req,_res,next) => next();
  const membership = (userId,institutionId) =>
    db.prepare("SELECT role,status FROM institution_memberships WHERE user_id=? AND institution_id=?")
      .get(userId,institutionId) || null;
  const feature = (institutionId,name) =>
    db.prepare("SELECT features_json FROM institution_subscriptions WHERE institution_id=? AND status='active'")
      .get(institutionId)?.features_json?.includes('"'+name+'"') || false;

  registerInstitutionStudentLifecycle({
    app,database:db,studentLifecycleRepository:createStudentLifecycleRepository(db),requireAuth:auth,requireMfaProduction:pass,enforceSameOrigin:pass,
    getInstitutionMembership:membership,hasInstitutionFeature:feature
  });

  const server = app.listen(0,"127.0.0.1");
  await new Promise(resolve => server.once("listening",resolve));
  const request = (user,path,options={}) => fetch(
    "http://127.0.0.1:"+server.address().port+path,
    {...options,headers:{"content-type":"application/json","x-user":user,...(options.headers||{})}}
  );
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));db.close();});
  return {db,request};
}

test("student lifecycle reads enforce institution membership and student self-access",async t=>{
  const {db,request}=await setup(t);
  const now=new Date().toISOString();
  db.prepare("INSERT INTO institution_student_status_history(id,institution_id,student_user_id,from_status,to_status,reason,actor_user_id,changed_at) VALUES(?,?,?,?,?,?,?,?)")
    .run("history-a","college-a","student-a","active","suspended","Synthetic test", "admin",now);

  let response=await request("student-a","/api/institutions/college-a/students/student-a/guardians");
  assert.equal(response.status,200);
  assert.equal((await response.json()).canManage,false);

  response=await request("student-a","/api/institutions/college-a/students/student-b/guardians");
  assert.equal(response.status,403);
  response=await request("student-a","/api/institutions/college-a/students/student-b/status-history");
  assert.equal(response.status,403);

  response=await request("student-a","/api/institutions/college-a/students/student-a/status-history");
  assert.equal(response.status,200);
  assert.equal((await response.json()).history.length,1);

  for (const user of ["admin","reviewer","reader"]) {
    response=await request(user,"/api/institutions/college-a/students/student-a/guardians");
    assert.equal(response.status,200,user+" should be allowed to read the institution-scoped guardian list");
  }
  response=await request("outsider","/api/institutions/college-a/students/student-a/guardians");
  assert.equal(response.status,403);
});

test("guardian mutations are institution-admin-only and keep cross-student records isolated",async t=>{
  const {db,request}=await setup(t);
  const payload={fullName:"Synthetic Guardian",relationship:"parent",email:"guardian@example.test",isPrimary:true};

  let response=await request("reviewer","/api/institutions/college-a/students/student-a/guardians",{method:"POST",body:JSON.stringify(payload)});
  assert.equal(response.status,403);
  response=await request("reader","/api/institutions/college-a/students/student-a/guardians",{method:"POST",body:JSON.stringify(payload)});
  assert.equal(response.status,403);
  response=await request("student-a","/api/institutions/college-a/students/student-a/guardians",{method:"POST",body:JSON.stringify(payload)});
  assert.equal(response.status,403);
  response=await request("outsider","/api/institutions/college-a/students/student-a/guardians",{method:"POST",body:JSON.stringify(payload)});
  assert.equal(response.status,403);

  response=await request("admin","/api/institutions/college-a/students/student-a/guardians",{method:"POST",body:JSON.stringify(payload)});
  assert.equal(response.status,201);
  const guardian=(await response.json()).guardian;
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM institution_student_lifecycle_audit WHERE action='guardian_created' AND institution_id='college-a'").get().n,1);

  response=await request("admin","/api/institutions/college-a/students/student-b/guardians/"+guardian.id,{method:"PATCH",body:JSON.stringify({...payload,fullName:"Wrong Student"})});
  assert.equal(response.status,404);
  response=await request("admin","/api/institutions/college-b/students/student-a/guardians/"+guardian.id,{method:"DELETE"});
  assert.equal(response.status,403);

  response=await request("student-a","/api/institutions/college-a/students/student-a/guardians");
  assert.equal(response.status,200);
  const own=(await response.json()).guardians;
  assert.equal(own.length,1);
  assert.equal(own[0].fullName,"Synthetic Guardian");

  response=await request("admin","/api/institutions/college-a/students/student-a/guardians/"+guardian.id,{method:"PATCH",body:JSON.stringify({...payload,fullName:"Updated Synthetic Guardian",isPrimary:false})});
  assert.equal(response.status,200);
  assert.equal((await response.json()).guardian.fullName,"Updated Synthetic Guardian");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM institution_student_lifecycle_audit WHERE action='guardian_updated'").get().n,1);

  response=await request("admin","/api/institutions/college-a/students/student-a/guardians/"+guardian.id,{method:"DELETE"});
  assert.equal(response.status,200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM institution_student_lifecycle_audit WHERE action='guardian_deleted'").get().n,1);
});

test("inactive membership and disabled entitlement fail closed",async t=>{
  const {db,request}=await setup(t);
  db.prepare("UPDATE institution_memberships SET status='suspended' WHERE user_id='student-a' AND institution_id='college-a'").run();
  let response=await request("student-a","/api/institutions/college-a/students/student-a/guardians");
  assert.equal(response.status,403);

  db.prepare("UPDATE institution_memberships SET status='active' WHERE user_id='student-a' AND institution_id='college-a'").run();
  db.prepare("UPDATE institution_subscriptions SET features_json='[]' WHERE institution_id='college-a'").run();
  response=await request("admin","/api/institutions/college-a/students/student-a/guardians");
  assert.equal(response.status,403);
});


test("bulk student promotion is admin-only, cohort-scoped, atomic and audited",async t=>{
 const {db,request}=await setup(t);
 db.exec(`
  CREATE TABLE institution_student_profiles(institution_id TEXT,user_id TEXT,program TEXT,department TEXT,academic_year TEXT,status TEXT,updated_at TEXT,PRIMARY KEY(institution_id,user_id));
  INSERT INTO institution_student_profiles VALUES('college-a','student-a','Class 3','A','2026-2027','active','2026-01-01'),('college-a','student-b','Class 3','A','2026-2027','active','2026-01-01');
 `);
 const path="/api/institutions/college-a/students/promote-bulk";
 let r=await request("reviewer",path,{method:"POST",body:JSON.stringify({studentUserIds:["student-a"],targetProgram:"Class 4",targetAcademicYear:"2027-2028"})});assert.equal(r.status,403);
 r=await request("admin",path,{method:"POST",body:JSON.stringify({studentUserIds:["student-a","student-b"],targetProgram:"Class 4",targetAcademicYear:"2027-2028"})});
 assert.equal(r.status,200);assert.equal((await r.json()).promotedCount,2);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM institution_student_promotions").get().n,2);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM institution_student_lifecycle_audit WHERE action='student_bulk_promoted'").get().n,2);
 assert.equal(db.prepare("SELECT DISTINCT program FROM institution_student_profiles WHERE institution_id='college-a'").get().program,"Class 4");
 r=await request("admin",path,{method:"POST",body:JSON.stringify({studentUserIds:["student-a","outsider"],targetProgram:"Class 5",targetAcademicYear:"2028-2029"})});
 assert.equal(r.status,409);assert.equal(db.prepare("SELECT COUNT(*) AS n FROM institution_student_promotions").get().n,2,"invalid cohort member must not partially promote");
 r=await request("admin",path,{method:"POST",body:JSON.stringify({studentUserIds:["student-a","student-a"],targetProgram:"Class 5",targetAcademicYear:"2028-2029"})});assert.equal(r.status,400);
 r=await request("admin",path,{method:"POST",body:JSON.stringify({studentUserIds:["student-a"],targetProgram:"Class 5",targetAcademicYear:"2028-2028"})});assert.equal(r.status,400);
 r=await request("outsider",path,{method:"POST",body:JSON.stringify({studentUserIds:["student-a"],targetProgram:"Class 5",targetAcademicYear:"2028-2029"})});assert.equal(r.status,403);
});
