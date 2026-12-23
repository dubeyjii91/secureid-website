import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import {DatabaseSync} from "node:sqlite";
import {registerInstitutionHR} from "../server/institution-hr.js";

async function setup(t){
 const database=new DatabaseSync(":memory:");
 database.exec(`
 PRAGMA foreign_keys=ON;
 CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT UNIQUE);
 CREATE TABLE institutions(id TEXT PRIMARY KEY,name TEXT);
 CREATE TABLE institution_subscriptions(institution_id TEXT PRIMARY KEY,features_json TEXT,status TEXT);
 CREATE TABLE institution_memberships(id TEXT PRIMARY KEY,institution_id TEXT,user_id TEXT,role TEXT,status TEXT);
 CREATE TABLE institution_staff(id TEXT PRIMARY KEY,institution_id TEXT,full_name TEXT NOT NULL,email TEXT,employee_code TEXT,department TEXT,designation TEXT,status TEXT,created_by TEXT,created_at TEXT,updated_at TEXT);
 INSERT INTO users VALUES('admin','admin@test'),('faculty','faculty@test'),('other','other@test');
 INSERT INTO institutions VALUES('college','College');
 INSERT INTO institution_subscriptions VALUES('college','["staff_management"]','active');
 INSERT INTO institution_memberships VALUES('a','college','admin','institution_admin','active'),('f','college','faculty','reviewer','active'),('o','college','other','student','active');
 INSERT INTO institution_staff VALUES('staff-1','college','Faculty Member','faculty@test','EMP-1','CSE','Assistant Professor','active','admin','2026-01-01','2026-01-01');
 `);
 const app=express();app.use(express.json());app.use((req,res,next)=>{req.user={id:req.get("x-user")||"",mfaVerified:true};next();});
 const auth=(req,res,next)=>req.user.id?next():res.status(401).end(),pass=(req,res,next)=>next();
 const membership=(u,i)=>database.prepare("SELECT role,status FROM institution_memberships WHERE user_id=? AND institution_id=?").get(u,i)||null;
 const feature=(i,f)=>database.prepare("SELECT features_json FROM institution_subscriptions WHERE institution_id=? AND status='active'").get(i)?.features_json?.includes('"'+f+'"')||false;
 registerInstitutionHR({app,database,requireAuth:auth,requireMfaProduction:pass,enforceSameOrigin:pass,getInstitutionMembership:membership,hasInstitutionFeature:feature});
 const server=app.listen(0,"127.0.0.1");await new Promise(r=>server.once("listening",r));
 const request=(user,path,options={})=>fetch("http://127.0.0.1:"+server.address().port+path,{...options,headers:{"content-type":"application/json","x-user":user,...(options.headers||{})}});
 t.after(async()=>{await new Promise(r=>server.close(r));database.close();});
 return {database,request};
}

test("institution admin assigns faculty workload and faculty can view only their own workload",async t=>{
 const {database,request}=await setup(t);
 let response=await request("admin","/api/institutions/college/staff/staff-1/link-account",{method:"POST",body:JSON.stringify({userId:"faculty"})});
 assert.equal(response.status,200);
 response=await request("admin","/api/institutions/college/hr/workload",{method:"POST",body:JSON.stringify({staffId:"staff-1",courseTitle:"Machine Learning",department:"CSE",academicYear:"2026-2027",term:"Semester 1",workloadType:"lecture",weeklyHours:6,notes:"Core AIML lectures"})});
 assert.equal(response.status,201);
 const created=(await response.json()).workload;
 response=await request("faculty","/api/institutions/college/hr/workload");
 assert.equal(response.status,200);
 const facultyData=await response.json();
 assert.equal(facultyData.workload.length,1);
 assert.equal(facultyData.workload[0].id,created.id);
 assert.equal(facultyData.summary.totalWeeklyHours,6);
 assert.equal(facultyData.canManage,false);
 response=await request("admin",`/api/institutions/college/hr/workload/${created.id}`,{method:"PATCH",body:JSON.stringify({status:"completed"})});
 assert.equal(response.status,200);
 assert.equal(database.prepare("SELECT action FROM institution_hr_audit WHERE entity_id=? ORDER BY created_at DESC LIMIT 1").get(created.id).action,"faculty_workload_status_changed");
});

test("only institution admins can assign workload and invalid hours are rejected",async t=>{
 const {request}=await setup(t);
 let response=await request("faculty","/api/institutions/college/hr/workload",{method:"POST",body:JSON.stringify({staffId:"staff-1",courseTitle:"AI",department:"CSE",academicYear:"2026-2027",term:"Semester 1",workloadType:"lecture",weeklyHours:4})});
 assert.equal(response.status,403);
 response=await request("admin","/api/institutions/college/hr/workload",{method:"POST",body:JSON.stringify({staffId:"staff-1",courseTitle:"AI",department:"CSE",academicYear:"2026-2027",term:"Semester 1",workloadType:"lecture",weeklyHours:61})});
 assert.equal(response.status,400);
});
