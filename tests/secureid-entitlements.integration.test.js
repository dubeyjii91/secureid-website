import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { DatabaseSync } from "node:sqlite";
import { registerSecureIdMonetization } from "../server/secureid-monetization.js";
import { getInstitutionStorageEntitlement, registerSecureIdEntitlements } from "../server/secureid-entitlements.js";

test("institution storage quotas are metered and admission approval creates institution-billed fee assessments without collecting payment", async t => {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE);
    CREATE TABLE institutions(id TEXT PRIMARY KEY,name TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE institution_subscriptions(institution_id TEXT PRIMARY KEY,plan_key TEXT NOT NULL,status TEXT NOT NULL,features_json TEXT NOT NULL DEFAULT '[]',starts_at TEXT,ends_at TEXT,updated_by TEXT,updated_at TEXT NOT NULL);
    CREATE TABLE institution_memberships(id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,user_id TEXT NOT NULL,role TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE secure_documents(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,size_bytes INTEGER NOT NULL,deleted_at INTEGER);
    CREATE TABLE institution_admission_requests(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,student_user_id TEXT NOT NULL,status TEXT NOT NULL,
      reviewed_by TEXT,updated_at TEXT NOT NULL
    );
    INSERT INTO users VALUES('owner','owner@example.test'),('student','student@example.test');
    INSERT INTO institutions VALUES('college-a','College A','2026-01-01'),('college-b','College B','2026-01-01');
    INSERT INTO institution_memberships VALUES('membership-a','college-a','student','student','active','2026-01-01','2026-01-01');
    INSERT INTO institution_subscriptions(institution_id,plan_key,status,features_json,updated_at) VALUES('college-a','starter','active','[]','2026-01-01');
    INSERT INTO secure_documents VALUES('doc-a','student',400,NULL);
    INSERT INTO institution_admission_requests(id,institution_id,student_user_id,status,reviewed_by,updated_at) VALUES('request-a','college-a','student','submitted',NULL,'2026-12-01');
    INSERT INTO institution_admission_requests(id,institution_id,student_user_id,status,reviewed_by,updated_at) VALUES('request-b','college-b','student','submitted',NULL,'2026-12-01');
  `);

  const app = express();
  app.use(express.json());
  app.use((req,res,next) => {
    req.user = { id:req.get("x-user") || "", role:req.get("x-role") || "user", mfaVerified:req.get("x-mfa") !== "false" };
    next();
  });
  const requireAuth = (req,res,next) => req.user.id ? next() : res.status(401).json({success:false});
  const requireMfaProduction = (req,res,next) => req.user.mfaVerified ? next() : res.status(403).json({success:false});
  registerSecureIdMonetization({app,database,requireAuth,requireMfaProduction,enforceSameOrigin:(req,res,next)=>next()});
  registerSecureIdEntitlements({app,database,requireAuth,requireMfaProduction,enforceSameOrigin:(req,res,next)=>next()});
  app.use((error,req,res,next) => res.status(500).json({success:false,message:error.message}));
  const server = app.listen(0,"127.0.0.1");
  await new Promise((resolve,reject) => { server.once("listening",resolve); server.once("error",reject); });
  t.after(async () => { await new Promise(resolve => server.close(resolve)); database.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const ownerHeaders = {"x-user":"owner","x-role":"owner","content-type":"application/json"};

  const quotaResponse = await fetch(base+"/api/admin/monetization/plans/starter/storage-quota",{
    method:"PUT",headers:ownerHeaders,body:JSON.stringify({quotaBytes:1048576})
  });
  assert.equal(quotaResponse.status,200,await quotaResponse.clone().text());
  const entitlement = getInstitutionStorageEntitlement(database,"student");
  assert.equal(entitlement.institution.id,"college-a");
  assert.equal(entitlement.quotaBytes,1048576);
  assert.equal(entitlement.usedBytes,400);
  assert.equal(entitlement.documents,1);

  const usageResponse = await fetch(base+"/api/storage/usage",{headers:{"x-user":"student"}});
  assert.equal(usageResponse.status,200);
  const usage = await usageResponse.json();
  assert.equal(usage.institutionStorage.usedBytes,400);
  assert.equal(usage.institutionStorage.remainingBytes,1048176);
  assert.equal(usage.institutionStorage.enforcement,"enforced");

  const noTermsApproval = database.prepare("UPDATE institution_admission_requests SET status='approved',updated_at='2026-12-11T10:00:00.000Z' WHERE id='request-b'").run();
  assert.equal(noTermsApproval.changes,1);
  await fetch(base+"/api/admin/monetization/admission-fee-assessments",{headers:ownerHeaders});
  let assessment = database.prepare("SELECT * FROM secureid_admission_fee_assessments WHERE admission_request_id='request-b'").get();
  assert.equal(assessment.status,"awaiting_terms");
  assert.equal(assessment.amount_paise,null);

  const termsResponse = await fetch(base+"/api/admin/monetization/institutions/college-a/admission-fee-terms",{
    method:"PUT",headers:ownerHeaders,body:JSON.stringify({amountPaise:250000,termsReference:"signed-institution-agreement-2026",agreed:true})
  });
  assert.equal(termsResponse.status,200,await termsResponse.clone().text());
  database.prepare("UPDATE institution_admission_requests SET status='approved',updated_at='2026-12-11T10:05:00.000Z' WHERE id='request-a'").run();
  await fetch(base+"/api/admin/monetization/admission-fee-assessments",{headers:ownerHeaders});
  assessment = database.prepare("SELECT * FROM secureid_admission_fee_assessments WHERE admission_request_id='request-a'").get();
  assert.equal(assessment.status,"pending");
  assert.equal(assessment.amount_paise,250000);
  assert.equal(assessment.terms_reference,"signed-institution-agreement-2026");

  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM secureid_financial_entries").get().count,0,
    "fee assessment must not create a payment ledger entry or collect money");
  const assessmentsResponse = await fetch(base+"/api/admin/monetization/admission-fee-assessments",{headers:{"x-user":"owner","x-role":"owner"}});
  assert.equal(assessmentsResponse.status,200);
  const assessments = await assessmentsResponse.json();
  assert.equal(assessments.assessments.length,2);
  assert.equal(assessments.collectionEnabled,false);

  const assessmentId = assessments.assessments.find(item => item.admissionRequestId === "request-a").id;
  const forbiddenSettlement = await fetch(base+"/api/admin/monetization/admission-fee-assessments/"+assessmentId,{
    method:"PATCH",headers:{"x-user":"student","content-type":"application/json"},body:JSON.stringify({status:"paid"})
  });
  assert.equal(forbiddenSettlement.status,403);
  const paidAssessment = await fetch(base+"/api/admin/monetization/admission-fee-assessments/"+assessmentId,{
    method:"PATCH",headers:ownerHeaders,body:JSON.stringify({status:"paid"})
  });
  assert.equal(paidAssessment.status,200,await paidAssessment.clone().text());
  const paidResult = await paidAssessment.json();
  assert.equal(paidResult.status,"paid");
  assert.equal(paidResult.collectionEnabled,false);
  assert.equal(paidResult.paymentGatewayUsed,false);
  assert.ok(paidResult.ledgerEntryId);
  const linkedLedger = database.prepare("SELECT category,status,amount_paise,institution_id,idempotency_key FROM secureid_financial_entries WHERE idempotency_key=?").get("admission-assessment-"+assessmentId);
  assert.equal(linkedLedger.category,"admission_service_fee");
  assert.equal(linkedLedger.status,"paid");
  assert.equal(linkedLedger.amount_paise,250000);
  assert.equal(linkedLedger.institution_id,"college-a");
  assert.equal(linkedLedger.idempotency_key,"admission-assessment-"+assessmentId);
  const duplicateSettlement = await fetch(base+"/api/admin/monetization/admission-fee-assessments/"+assessmentId,{
    method:"PATCH",headers:ownerHeaders,body:JSON.stringify({status:"paid"})
  });
  assert.equal(duplicateSettlement.status,409,"settlement is one-way and idempotent");

  await fetch(base+"/api/admin/monetization/institutions/college-b/admission-fee-terms",{
    method:"PUT",headers:ownerHeaders,body:JSON.stringify({amountPaise:175000,termsReference:"college-b-agreement-2026",agreed:true})
  });
  const refreshedAssessments = await (await fetch(base+"/api/admin/monetization/admission-fee-assessments",{headers:{"x-user":"owner","x-role":"owner"}})).json();
  const voidAssessmentId = refreshedAssessments.assessments.find(item => item.admissionRequestId === "request-b").id;
  const voidAssessment = await fetch(base+"/api/admin/monetization/admission-fee-assessments/"+voidAssessmentId,{
    method:"PATCH",headers:ownerHeaders,body:JSON.stringify({status:"void"})
  });
  assert.equal(voidAssessment.status,200,await voidAssessment.clone().text());
  assert.equal((await voidAssessment.json()).status,"void");
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM secureid_entitlements_audit WHERE action IN ('admission_fee_assessment_paid','admission_fee_assessment_void')").get().count,2);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM secureid_financial_entries").get().count,1,
    "only the manually received assessment creates one linked ledger entry; void creates none");
  const revenueOverview = await (await fetch(base+"/api/admin/monetization/overview",{headers:{"x-user":"owner","x-role":"owner"}})).json();
  assert.equal(revenueOverview.totals.paidPaise,250000);
  assert.equal(revenueOverview.livePaymentsEnabled,false);

  const forbidden = await fetch(base+"/api/admin/monetization/admission-fee-assessments",{headers:{"x-user":"student"}});
  assert.equal(forbidden.status,403);
  const mfaDenied = await fetch(base+"/api/admin/monetization/admission-fee-assessments",{headers:{"x-user":"owner","x-role":"owner","x-mfa":"false"}});
  assert.equal(mfaDenied.status,403);
});
