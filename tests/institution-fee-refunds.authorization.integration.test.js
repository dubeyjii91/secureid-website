import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { DatabaseSync } from "node:sqlite";
import { registerInstitutionFeeRefunds } from "../server/institution-fee-refunds.js";

async function setup(t) {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE);
    CREATE TABLE institutions(id TEXT PRIMARY KEY,name TEXT);
    CREATE TABLE institution_memberships(id TEXT PRIMARY KEY,institution_id TEXT,user_id TEXT,role TEXT,status TEXT);
    CREATE TABLE institution_fee_invoices(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,student_user_id TEXT NOT NULL,
      fee_head TEXT NOT NULL,amount_paise INTEGER NOT NULL,status TEXT NOT NULL,updated_at TEXT
    );
    CREATE TABLE institution_fee_payments(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,invoice_id TEXT NOT NULL,
      student_user_id TEXT NOT NULL,amount_paise INTEGER NOT NULL,method TEXT,reference TEXT,created_at TEXT
    );
    INSERT INTO users VALUES
      ('admin-a','admin-a@test'),('finance-a','finance-a@test'),('accounts-a','accounts-a@test'),
      ('admin-b','admin-b@test'),('student-a','student-a@test'),('student-b','student-b@test');
    INSERT INTO institutions VALUES('college-a','College A'),('college-b','College B');
    INSERT INTO institution_memberships VALUES
      ('aa','college-a','admin-a','institution_admin','active'),
      ('fa','college-a','finance-a','finance_manager','active'),
      ('ac','college-a','accounts-a','accounts','active'),
      ('ab','college-b','admin-b','institution_admin','active'),
      ('sa','college-a','student-a','student','active');
    INSERT INTO institution_fee_invoices VALUES
      ('invoice-a','college-a','student-a','Tuition',100000,'paid',NULL),
      ('invoice-b','college-b','student-b','Tuition',50000,'paid',NULL);
    INSERT INTO institution_fee_payments VALUES
      ('payment-a','college-a','invoice-a','student-a',80000,'upi','ref-a','2026-12-11'),
      ('payment-b','college-b','invoice-b','student-b',50000,'upi','ref-b','2026-12-11');
  `);

  const app=express();
  app.use(express.json());
  app.use((req,res,next)=>{req.user={id:req.get("x-user")||""};next();});
  const requireAuth=(req,res,next)=>req.user.id?next():res.status(401).end();
  const pass=(_req,_res,next)=>next();
  const membership=(userId,institutionId)=>db.prepare(
    "SELECT role,status FROM institution_memberships WHERE user_id=? AND institution_id=?"
  ).get(userId,institutionId)||null;
  const entitled=new Set(["college-a","college-b"]);
  registerInstitutionFeeRefunds({
    app,database:db,requireAuth,requireMfaProduction:pass,enforceSameOrigin:pass,
    getInstitutionMembership:membership,
    hasInstitutionFeature:(institutionId,feature)=>feature==="finance"&&entitled.has(institutionId)
  });
  const server=app.listen(0,"127.0.0.1");
  await new Promise(resolve=>server.once("listening",resolve));
  const request=(user,path,options={})=>fetch("http://127.0.0.1:"+server.address().port+path,{
    ...options,headers:{"content-type":"application/json","x-user":user,...(options.headers||{})}
  });
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));db.close();});
  return {db,request,entitled};
}

test("refund requests enforce role, tenant, payment ownership and outstanding refundable amount",async t=>{
  const {request}=await setup(t);
  const path="/api/institutions/college-a/finance/payments/payment-a/refunds";
  const noRole=await request("student-a",path,{method:"POST",body:JSON.stringify({
    studentUserId:"student-a",amountPaise:10000,reason:"Duplicate fee payment",idempotencyKey:"refund-request-001"
  })});
  assert.equal(noRole.status,403);

  const wrongStudent=await request("admin-a",path,{method:"POST",body:JSON.stringify({
    studentUserId:"student-b",amountPaise:10000,reason:"Duplicate fee payment",idempotencyKey:"refund-request-002"
  })});
  assert.equal(wrongStudent.status,404);

  const crossTenant=await request("admin-b",path,{method:"POST",body:JSON.stringify({
    studentUserId:"student-a",amountPaise:10000,reason:"Duplicate fee payment",idempotencyKey:"refund-request-003"
  })});
  assert.equal(crossTenant.status,403);

  const tooMuch=await request("admin-a",path,{method:"POST",body:JSON.stringify({
    studentUserId:"student-a",amountPaise:90000,reason:"Duplicate fee payment",idempotencyKey:"refund-request-004"
  })});
  assert.equal(tooMuch.status,409);

  const created=await request("admin-a",path,{method:"POST",headers:{"Idempotency-Key":"refund-request-005"},body:JSON.stringify({
    studentUserId:"student-a",amountPaise:30000,reason:"Duplicate fee payment"
  })});
  assert.equal(created.status,201);
  const createdBody=await created.json();
  assert.equal(createdBody.refund.status,"requested");

  const duplicate=await request("admin-a",path,{method:"POST",headers:{"Idempotency-Key":"refund-request-005"},body:JSON.stringify({
    studentUserId:"student-a",amountPaise:30000,reason:"Duplicate fee payment"
  })});
  assert.equal(duplicate.status,200);
  assert.equal((await duplicate.json()).duplicate,true);
  assert.equal((await request("admin-a",path,{method:"POST",headers:{"Idempotency-Key":"refund-request-006"},body:JSON.stringify({
    studentUserId:"student-a",amountPaise:60000,reason:"Another duplicate payment"
  })})).status,409);
});

test("refund review blocks self-review, cross-tenant access and invalid state transitions",async t=>{
  const {request,db}=await setup(t);
  const created=await request("admin-a","/api/institutions/college-a/finance/payments/payment-a/refunds",{
    method:"POST",headers:{"Idempotency-Key":"refund-request-101"},
    body:JSON.stringify({studentUserId:"student-a",amountPaise:20000,reason:"Duplicate fee payment"})
  });
  assert.equal(created.status,201);
  const refundId=(await created.json()).refund.id;
  const path="/api/institutions/college-a/finance/refunds/"+refundId;

  const selfReview=await request("admin-a",path,{method:"PATCH",body:JSON.stringify({
    decision:"approve",reviewNote:"Approved after review"
  })});
  assert.equal(selfReview.status,403);

  const otherTenant=await request("admin-b","/api/institutions/college-b/finance/refunds/"+refundId,{
    method:"PATCH",body:JSON.stringify({decision:"approve",reviewNote:"Approved after review"})
  });
  assert.equal(otherTenant.status,404);

  const approved=await request("finance-a",path,{method:"PATCH",body:JSON.stringify({
    decision:"approve",reviewNote:"Verified supporting documents"
  })});
  assert.equal(approved.status,200);
  assert.equal((await approved.json()).status,"approved");

  const approveAgain=await request("accounts-a",path,{method:"PATCH",body:JSON.stringify({
    decision:"approve",reviewNote:"Trying duplicate approval"
  })});
  assert.equal(approveAgain.status,409);

  const recordWithoutRef=await request("accounts-a",path,{method:"PATCH",body:JSON.stringify({
    decision:"record",reviewNote:"Refund completed"
  })});
  assert.equal(recordWithoutRef.status,400);

  const recorded=await request("accounts-a",path,{method:"PATCH",body:JSON.stringify({
    decision:"record",reviewNote:"Bank transfer confirmed",externalReference:"BANK-REF-2026-001"
  })});
  assert.equal(recorded.status,200);
  assert.equal((await recorded.json()).status,"recorded");
  assert.equal(db.prepare("SELECT status FROM institution_fee_invoices WHERE id='invoice-a'").get().status,"partial");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM institution_fee_refund_audit WHERE refund_id=?").get(refundId).n,3);
});

test("refund queue is restricted to entitled finance roles and does not expose another institution",async t=>{
  const {request,entitled}=await setup(t);
  const denied=await request("student-a","/api/institutions/college-a/finance/refunds");
  assert.equal(denied.status,403);
  const allowed=await request("finance-a","/api/institutions/college-a/finance/refunds");
  assert.equal(allowed.status,200);
  assert.equal(allowed.headers.get("cache-control"),"private, no-store");
  const body=await allowed.json();
  assert.equal(body.payments.every(p=>p.id!=="payment-b"),true);
  assert.equal(body.refunds.some(r=>r.studentUserId==="student-b"&&r.paymentId==="payment-b"),false);
  entitled.delete("college-a");
  const notEntitled=await request("finance-a","/api/institutions/college-a/finance/refunds");
  assert.equal(notEntitled.status,403);
  assert.equal((await notEntitled.json()).code,"FEATURE_NOT_ENTITLED");
});
