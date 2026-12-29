import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { DatabaseSync } from "node:sqlite";
import { registerInstitutionTransport } from "../server/institution-transport.js";

async function setup(t){
  const database=new DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE institutions(id TEXT PRIMARY KEY);
    CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL);
    INSERT INTO institutions VALUES('college-a'),('college-b');
    INSERT INTO users VALUES('admin-a','admin@example.test'),('student-a','student-a@example.test'),('student-b','student-b@example.test');
  `);
  const memberships={
    "admin-a:college-a":{role:"institution_admin",status:"active"},
    "student-a:college-a":{role:"student",status:"active"},
    "student-b:college-a":{role:"student",status:"active"}
  };
  const app=express();app.use(express.json());
  app.use((req,res,next)=>{req.user={id:req.get("x-user")||"admin-a"};next();});
  const pass=(req,res,next)=>next();
  registerInstitutionTransport({app,database,requireAuth:pass,requireMfaProduction:pass,enforceSameOrigin:pass,
    getInstitutionMembership:(userId,institutionId)=>memberships[userId+":"+institutionId]||null,
    hasInstitutionFeature:()=>true});
  const server=app.listen(0);await new Promise(resolve=>server.once("listening",resolve));
  t.after(()=>{server.close();database.close();});
  const request=async(user,path,options={})=>fetch(`http://127.0.0.1:${server.address().port}${path}`,{...options,headers:{"content-type":"application/json","x-user":user,...options.headers},body:options.body===undefined?undefined:options.body});
  return {database,request};
}

test("transport setup enforces fleet capacity, tenant scope and student-only roster visibility",async t=>{
  const {request}=await setup(t);
  let response=await request("admin-a","/api/institutions/college-a/transport/vehicles",{method:"POST",body:JSON.stringify({registrationNumber:"JH01AB1234",vehicleType:"School bus",capacity:1})});
  assert.equal(response.status,201);const vehicleId=(await response.json()).vehicleId;
  response=await request("admin-a","/api/institutions/college-a/transport/routes",{method:"POST",body:JSON.stringify({routeCode:"R-01",routeName:"North route",vehicleId,driverName:"Driver One",driverPhone:"9876543210"})});
  assert.equal(response.status,201);const routeId=(await response.json()).routeId;
  response=await request("admin-a",`/api/institutions/college-a/transport/routes/${routeId}/stops`,{method:"POST",body:JSON.stringify({stopName:"Main Square",sequence:1,pickupTime:"07:30",dropTime:"14:30",feePaise:120000})});
  assert.equal(response.status,201);const stopId=(await response.json()).stopId;
  response=await request("admin-a","/api/institutions/college-a/transport/assignments",{method:"POST",body:JSON.stringify({studentUserId:"student-a",routeId,stopId,academicYear:"2026-27",effectiveFrom:"2026-12-01"})});
  assert.equal(response.status,201);
  response=await request("admin-a","/api/institutions/college-a/transport/routes",{method:"POST",body:JSON.stringify({routeCode:"R-02",routeName:"South route",vehicleId,driverName:"Driver Two"})});
  assert.equal(response.status,201);const secondRouteId=(await response.json()).routeId;
  response=await request("admin-a",`/api/institutions/college-a/transport/routes/${secondRouteId}/stops`,{method:"POST",body:JSON.stringify({stopName:"South Square",sequence:1,pickupTime:"07:45",feePaise:100000})});
  assert.equal(response.status,201);const secondStopId=(await response.json()).stopId;
  response=await request("admin-a","/api/institutions/college-a/transport/assignments",{method:"POST",body:JSON.stringify({studentUserId:"student-b",routeId:secondRouteId,stopId:secondStopId,academicYear:"2026-27",effectiveFrom:"2026-12-01"})});
  assert.equal(response.status,409,"Capacity must be shared across routes using the same vehicle.");
  response=await request("student-a","/api/institutions/college-a/transport");
  const studentData=await response.json();
  assert.equal(response.status,200);assert.equal(studentData.assignments.length,1);assert.equal(studentData.routes.length,1);
  assert.equal(studentData.assignments[0].driverName,"Driver One");assert.equal(studentData.vehicles.length,0);
  response=await request("student-a",`/api/institutions/college-b/transport`);
  assert.equal(response.status,403,"A student cannot read transport from another institution.");
  response=await request("admin-a",`/api/institutions/college-a/transport/routes/${routeId}`,{method:"PATCH",body:JSON.stringify({status:"inactive"})});
  assert.equal(response.status,409,"A route with active riders cannot be paused.");
  response=await request("admin-a",`/api/institutions/college-a/transport/assignments/${studentData.assignments[0].id}`,{method:"PATCH",body:JSON.stringify({status:"inactive"})});
  assert.equal(response.status,200);
  response=await request("admin-a",`/api/institutions/college-a/transport/routes/${routeId}`,{method:"PATCH",body:JSON.stringify({status:"inactive"})});
  assert.equal(response.status,200);
});
