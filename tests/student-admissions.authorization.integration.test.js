import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { DatabaseSync } from "node:sqlite";
import { registerStudentAdmissions } from "../server/student-admissions.js";

async function setup(t) {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE);
    CREATE TABLE institutions(id TEXT PRIMARY KEY,name TEXT NOT NULL);
    CREATE TABLE institution_subscriptions(
      institution_id TEXT PRIMARY KEY,status TEXT NOT NULL,starts_at TEXT,ends_at TEXT
    );
    CREATE TABLE institution_partnership_profiles(
      institution_id TEXT PRIMARY KEY,payment_status TEXT
    );
    CREATE TABLE institution_memberships(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,user_id TEXT NOT NULL,
      role TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT,updated_at TEXT,
      UNIQUE(institution_id,user_id)
    );
    CREATE TABLE institution_student_profiles(
      institution_id TEXT NOT NULL,user_id TEXT NOT NULL,student_number TEXT,department TEXT,
      program TEXT,academic_year TEXT,status TEXT,created_at TEXT,updated_at TEXT,
      UNIQUE(institution_id,user_id)
    );
    INSERT INTO users VALUES
      ('admin-a','admin-a@test'),('admin-b','admin-b@test'),
      ('reviewer-a','reviewer-a@test'),('student-a','student-a@test'),
      ('student-b','student-b@test'),('outsider','outsider@test');
    INSERT INTO institutions VALUES('college-a','College A'),('college-b','College B');
    INSERT INTO institution_subscriptions VALUES
      ('college-a','pilot',NULL,NULL),('college-b','pilot',NULL,NULL);
    INSERT INTO institution_memberships VALUES
      ('admin-a-member','college-a','admin-a','institution_admin','active','2026-01-01','2026-01-01'),
      ('reviewer-a-member','college-a','reviewer-a','reviewer','active','2026-01-01','2026-01-01'),
      ('admin-b-member','college-b','admin-b','institution_admin','active','2026-01-01','2026-01-01');
  `);

  const app = express();
  app.use(express.json());
  app.use((req,res,next) => {
    req.user = { id: req.get("x-user") || "", email: req.get("x-email") || "" };
    next();
  });
  const auth = (req,res,next) => req.user.id ? next() : res.status(401).end();
  const pass = (_req,_res,next) => next();
  const membership = (userId,institutionId) =>
    db.prepare("SELECT role,status FROM institution_memberships WHERE user_id=? AND institution_id=?")
      .get(userId,institutionId) || null;
  const encrypt = (value) => ({ payload: Buffer.from(JSON.stringify(value)).toString("base64") });
  const decrypt = (value) => JSON.parse(Buffer.from(value.payload, "base64").toString("utf8"));

  registerStudentAdmissions({
    app,database:db,requireAuth:auth,requireMfaProduction:pass,enforceSameOrigin:pass,
    getInstitutionMembership:membership,encrypt,decrypt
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

const application = (institutionId, extra={}) => ({
  institutionId,consent:true,fullName:"Synthetic Student",course:"B.Tech AIML",
  department:"AIML",academicYear:"2026-2027",admissionYear:"2026",studentNumber:"SYN-001",
  message:"Synthetic test application",...extra
});

test("admission submission requires consent, active institution and returns only the applicant's own records",async t=>{
  const {db,request}=await setup(t);
  let response=await request("student-a","/api/admissions/applications",{
    method:"POST",body:JSON.stringify(application("college-a",{consent:false}))
  });
  assert.equal(response.status,400);

  response=await request("student-a","/api/admissions/applications",{
    method:"POST",body:JSON.stringify(application("missing-college"))
  });
  assert.equal(response.status,404);

  response=await request("student-a","/api/admissions/applications",{
    method:"POST",body:JSON.stringify(application("college-a"))
  });
  assert.equal(response.status,201);
  const created=(await response.json()).application;
  assert.equal(created.status,"submitted");
  assert.equal(db.prepare("SELECT encrypted_application FROM institution_admission_requests WHERE id=?").get(created.id).encrypted_application.includes("Synthetic Student"),false);

  response=await request("student-b","/api/admissions/mine");
  assert.equal((await response.json()).applications.length,0);
  response=await request("student-a","/api/admissions/mine");
  const own=(await response.json()).applications;
  assert.equal(own.length,1);
  assert.equal(own[0].fullName,"Synthetic Student");

  response=await request("student-a","/api/admissions/applications",{
    method:"POST",body:JSON.stringify(application("college-a"))
  });
  assert.equal(response.status,409);
});

test("only the applicant can withdraw a pending request and other institution users cannot read application PII",async t=>{
  const {db,request}=await setup(t);
  let response=await request("student-a","/api/admissions/applications",{
    method:"POST",body:JSON.stringify(application("college-a"))
  });
  const created=(await response.json()).application;

  response=await request("student-b","/api/admissions/applications/"+created.id,{method:"DELETE"});
  assert.equal(response.status,404);
  response=await request("reviewer-a","/api/institutions/college-a/admission-requests");
  assert.equal(response.status,403);
  response=await request("admin-b","/api/institutions/college-a/admission-requests");
  assert.equal(response.status,403);
  response=await request("admin-a","/api/institutions/college-a/admission-requests");
  assert.equal(response.status,200);
  assert.equal((await response.json()).applications[0].fullName,"Synthetic Student");

  response=await request("student-a","/api/admissions/applications/"+created.id,{method:"DELETE"});
  assert.equal(response.status,200);
  assert.equal(db.prepare("SELECT status FROM institution_admission_requests WHERE id=?").get(created.id).status,"withdrawn");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM institution_admission_audit WHERE request_id=? AND action='withdrawn'").get(created.id).n,1);
});

test("only the institution administrator can approve admissions and approval creates the scoped student membership",async t=>{
  const {db,request}=await setup(t);
  let response=await request("student-a","/api/admissions/applications",{
    method:"POST",body:JSON.stringify(application("college-a"))
  });
  const created=(await response.json()).application;

  response=await request("reviewer-a","/api/institutions/college-a/admission-requests/"+created.id,{
    method:"PATCH",body:JSON.stringify({status:"approved",reviewNote:"Reviewed"})
  });
  assert.equal(response.status,403);
  response=await request("admin-b","/api/institutions/college-a/admission-requests/"+created.id,{
    method:"PATCH",body:JSON.stringify({status:"approved",reviewNote:"Reviewed"})
  });
  assert.equal(response.status,403);

  response=await request("admin-a","/api/institutions/college-a/admission-requests/"+created.id,{
    method:"PATCH",body:JSON.stringify({status:"approved",reviewNote:"Documents checked"})
  });
  assert.equal(response.status,200);
  assert.equal((await response.json()).status,"approved");
  const membership=db.prepare("SELECT role,status FROM institution_memberships WHERE institution_id='college-a' AND user_id='student-a'").get();
  assert.deepEqual({...membership},{role:"student",status:"active"});
  const profile=db.prepare("SELECT student_number,department,program,academic_year,status FROM institution_student_profiles WHERE institution_id='college-a' AND user_id='student-a'").get();
  assert.deepEqual({...profile},{student_number:"SYN-001",department:"AIML",program:"B.Tech AIML",academic_year:"2026-2027",status:"active"});
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM institution_admission_audit WHERE request_id=? AND action='approved'").get(created.id).n,1);
});


test("institution admission review paginates large datasets and keeps totals tenant-scoped",async t=>{
  const {db,request}=await setup(t);
  const insert=db.prepare(`
    INSERT INTO institution_admission_requests
      (id,institution_id,student_user_id,encrypted_application,status,consent_version,consented_at,created_at,updated_at)
    VALUES(?,?,?,?,?,'student-admission-v1','2026-01-01','2026-01-01','2026-01-01')
  `);
  for(let index=0;index<55;index++){
    insert.run("college-a-"+index,"college-a","student-a",JSON.stringify({payload:Buffer.from(JSON.stringify({fullName:"Applicant "+index})).toString("base64")}),"approved");
  }
  for(let index=0;index<5;index++){
    db.prepare("INSERT INTO users(id,email) VALUES(?,?)").run("pending-"+index,"pending-"+index+"@test");
    insert.run("college-a-pending-"+index,"college-a","pending-"+index,JSON.stringify({payload:Buffer.from(JSON.stringify({fullName:"Pending "+index})).toString("base64")}),"submitted");
  }
  insert.run("college-b-only","college-b","student-b",JSON.stringify({payload:Buffer.from(JSON.stringify({fullName:"Other tenant"})).toString("base64")}),"approved");

  let response=await request("admin-a","/api/institutions/college-a/admission-requests?page=1&pageSize=20&status=all");
  assert.equal(response.status,200);
  let result=await response.json();
  assert.equal(result.applications.length,20);
  assert.deepEqual(result.pagination,{page:1,pageSize:20,total:60,pendingCount:5,hasMore:true});
  assert.ok(result.applications.every(item=>item.institutionId==="college-a"));

  response=await request("admin-a","/api/institutions/college-a/admission-requests?page=3&pageSize=20&status=all");
  result=await response.json();
  assert.equal(result.applications.length,20);
  assert.equal(result.pagination.hasMore,false);

  response=await request("admin-a","/api/institutions/college-a/admission-requests?page=1&pageSize=500&status=approved");
  result=await response.json();
  assert.equal(result.applications.length,55);
  assert.equal(result.pagination.pageSize,100);
  assert.equal(result.pagination.total,55);

  response=await request("admin-a","/api/institutions/college-a/admission-requests?status=invalid");
  assert.equal(response.status,400);
});
