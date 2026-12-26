import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { DatabaseSync } from "node:sqlite";
import { registerSecureIdMonetization } from "../server/secureid-monetization.js";
import { registerSecureIdEntitlements } from "../server/secureid-entitlements.js";

test("approved admissions become institution-only fee assessments and reconcile once to the owner ledger", async t => {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE);
    CREATE TABLE institutions(id TEXT PRIMARY KEY,name TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE institution_admission_requests(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL REFERENCES institutions(id),
      student_user_id TEXT NOT NULL REFERENCES users(id),status TEXT NOT NULL,
      created_at TEXT NOT NULL,updated_at TEXT NOT NULL
    );
    INSERT INTO users VALUES('owner','owner@example.test'),('student','student@example.test');
    INSERT INTO institutions VALUES('college-a','College A','2026-01-01');
    INSERT INTO secureid_plan_catalog(plan_key,updated_at) VALUES('starter','2026-01-01');
    INSERT INTO institution_admission_requests VALUES('request-a','college-a','student','submitted','2026-12-01','2026-12-01');
  `);
  const app=express();
  app.use(express.json());
  app.use((req,res,next)=>{
    const role=req.get("x-role")||"student";
    req.user={id:role==="owner"?"owner":"student",role,mfaVerified:req.get("x-mfa")!=="false"};
    next();
  });
  const requireAuth=(req,res,next)=>req.user.id?next():res.status(401).json({success:false});
  const requireMfaProduction=(req,res,next)=>req.user.mfaVerified?next():res.status(403).json({success:false});
  registerSecureIdMonetization({app,database,requireAuth,requireMfaProduction,enforceSameOrigin:(req,res,next)=>next()});
  registerSecureIdEntitlements({app,database,requireAuth,requireMfaProduction,enforceSameOrigin:(req,res,next)=>next()});
  database.prepare("UPDATE institution_admission_requests SET status='approved',updated_at='2026-12-02' WHERE id='request-a'").run();
  app.use((error,req,res,next)=>res.status(500).json({success:false,message:error.message}));
  const server=app.listen(0,"127.0.0.1");
  await new Promise(resolve=>server.once("listening",resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));database.close();});
  const base=`http://127.0.0.1:${server.address().port}`;
  const headers=(role="owner")=>({"x-role":role,"content-type":"application/json"});

  const initial=await fetch(base+"/api/admin/monetization/admission-fee-assessments",{headers:headers()});
  assert.equal(initial.status,200);
  const first=(await initial.json()).assessments[0];
  assert.equal(first.status,"awaiting_terms");
  assert.equal(first.amountPaise,null);
  assert.equal(first.studentEmail,"student@example.test");

  const forbidden=await fetch(base+"/api/admin/monetization/admission-fee-assessments",{headers:headers("student")});
  assert.equal(forbidden.status,403);

  const terms=await fetch(base+"/api/admin/monetization/institutions/college-a/admission-fee-terms",{
    method:"PUT",headers:headers(),body:JSON.stringify({amountPaise:125050,termsReference:"SIGNED-AGREEMENT-2026",agreed:true})
  });
  assert.equal(terms.status,200,await terms.clone().text());
  assert.equal((await terms.json()).assessmentsUpdated,1);

  const pending=(await (await fetch(base+"/api/admin/monetization/admission-fee-assessments",{headers:headers()})).json()).assessments[0];
  assert.equal(pending.status,"pending");
  assert.equal(pending.amountPaise,125050);
  assert.equal(pending.termsReference,"SIGNED-AGREEMENT-2026");

  const paid=await fetch(base+"/api/admin/monetization/admission-fee-assessments/"+pending.id,{
    method:"PATCH",headers:headers(),body:JSON.stringify({status:"paid"})
  });
  assert.equal(paid.status,200,await paid.clone().text());
  const paidData=await paid.json();
  assert.equal(paidData.collectionEnabled,false);
  assert.equal(paidData.paymentGatewayUsed,false);

  const repeated=await fetch(base+"/api/admin/monetization/admission-fee-assessments/"+pending.id,{
    method:"PATCH",headers:headers(),body:JSON.stringify({status:"paid"})
  });
  assert.equal(repeated.status,409);
  const ledger=database.prepare("SELECT category,status,amount_paise,institution_id,student_user_id,idempotency_key FROM secureid_financial_entries").all();
  assert.equal(ledger.length,1);
  assert.equal(ledger[0].category,"admission_service_fee");
  assert.equal(ledger[0].status,"paid");
  assert.equal(Number(ledger[0].amount_paise),125050);
  assert.equal(ledger[0].institution_id,"college-a");
  assert.equal(ledger[0].student_user_id,"student");
});
