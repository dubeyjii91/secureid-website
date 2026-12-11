import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { DatabaseSync } from "node:sqlite";
import { registerInstitutionFeeGateway } from "../server/institution-fee-gateway.js";

async function setup(t) {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE);
    CREATE TABLE institutions(id TEXT PRIMARY KEY,name TEXT);
    CREATE TABLE institution_memberships(id TEXT PRIMARY KEY,institution_id TEXT,user_id TEXT,role TEXT,status TEXT);
    CREATE TABLE institution_fee_invoices(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,student_user_id TEXT NOT NULL,
      amount_paise INTEGER NOT NULL,status TEXT NOT NULL
    );
    CREATE TABLE institution_fee_payments(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,invoice_id TEXT NOT NULL,
      student_user_id TEXT NOT NULL,amount_paise INTEGER NOT NULL
    );
    CREATE TABLE institution_operations_audit(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,actor_user_id TEXT NOT NULL,
      action TEXT NOT NULL,entity_type TEXT NOT NULL,entity_id TEXT NOT NULL,
      details_json TEXT NOT NULL,created_at TEXT NOT NULL
    );
    INSERT INTO users VALUES
      ('student-a','student-a@test'),('student-b','student-b@test'),
      ('admin-a','admin-a@test'),('admin-b','admin-b@test');
    INSERT INTO institutions VALUES('college-a','College A'),('college-b','College B');
    INSERT INTO institution_memberships VALUES
      ('sa','college-a','student-a','student','active'),
      ('sb','college-a','student-b','student','active'),
      ('aa','college-a','admin-a','institution_admin','active'),
      ('ab','college-b','admin-b','institution_admin','active');
    INSERT INTO institution_fee_invoices VALUES
      ('invoice-a','college-a','student-a',100000,'pending'),
      ('invoice-b','college-a','student-b',50000,'pending'),
      ('invoice-c','college-b','student-b',25000,'pending');
    INSERT INTO institution_fee_payments VALUES
      ('payment-a','college-a','invoice-a','student-a',20000);
  `);

  const app = express();
  app.use(express.json());
  app.use((req,res,next) => {
    req.user = { id: req.get("x-user") || "" };
    next();
  });
  const auth = (req,res,next) => req.user.id ? next() : res.status(401).end();
  const pass = (_req,_res,next) => next();
  const membership = (userId,institutionId) =>
    db.prepare("SELECT role,status FROM institution_memberships WHERE user_id=? AND institution_id=?")
      .get(userId,institutionId) || null;
  const features = new Set(["college-a:finance","college-b:finance"]);
  registerInstitutionFeeGateway({
    app,database:db,requireAuth:auth,requireMfaProduction:pass,enforceSameOrigin:pass,
    getInstitutionMembership:membership,
    hasInstitutionFeature:(institutionId,name)=>features.has(institutionId+":"+name)
  });

  const server = app.listen(0,"127.0.0.1");
  await new Promise(resolve=>server.once("listening",resolve));
  const request = (user,path,options={}) => fetch(
    "http://127.0.0.1:"+server.address().port+path,
    {...options,headers:{"content-type":"application/json","x-user":user,...(options.headers||{})}}
  );
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));db.close();});
  return {db,request,features};
}

test("students can only create a payment link for their own institution invoice",async t=>{
  const oldKeyId=process.env.RAZORPAY_KEY_ID,oldSecret=process.env.RAZORPAY_KEY_SECRET;
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
  t.after(()=>{
    if(oldKeyId===undefined)delete process.env.RAZORPAY_KEY_ID;else process.env.RAZORPAY_KEY_ID=oldKeyId;
    if(oldSecret===undefined)delete process.env.RAZORPAY_KEY_SECRET;else process.env.RAZORPAY_KEY_SECRET=oldSecret;
  });

  const {request}=await setup(t);
  const own=await request("student-a","/api/institutions/college-a/finance/invoices/invoice-a/payment-link",{method:"POST"});
  assert.equal(own.status,503,"A valid own-invoice request must stop safely when provider credentials are absent.");
  assert.match((await own.json()).message,/not configured/i);

  const anotherStudent=await request("student-a","/api/institutions/college-a/finance/invoices/invoice-b/payment-link",{method:"POST"});
  assert.equal(anotherStudent.status,403,"A student must not create links for another student's invoice.");

  const otherInstitution=await request("student-a","/api/institutions/college-b/finance/invoices/invoice-c/payment-link",{method:"POST"});
  assert.equal(otherInstitution.status,403,"A student cannot cross institution membership boundaries.");

  const foreignInvoice=await request("student-a","/api/institutions/college-a/finance/invoices/invoice-c/payment-link",{method:"POST"});
  assert.equal(foreignInvoice.status,404,"An invoice from another institution must not resolve inside this institution.");
});

test("institution administrators remain tenant-scoped and finance entitlement is mandatory",async t=>{
  const oldKeyId=process.env.RAZORPAY_KEY_ID,oldSecret=process.env.RAZORPAY_KEY_SECRET;
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
  t.after(()=>{
    if(oldKeyId===undefined)delete process.env.RAZORPAY_KEY_ID;else process.env.RAZORPAY_KEY_ID=oldKeyId;
    if(oldSecret===undefined)delete process.env.RAZORPAY_KEY_SECRET;else process.env.RAZORPAY_KEY_SECRET=oldSecret;
  });

  const {request,features}=await setup(t);
  const ownInstitution=await request("admin-a","/api/institutions/college-a/finance/invoices/invoice-b/payment-link",{method:"POST"});
  assert.equal(ownInstitution.status,503,"An institution administrator may act on invoices within their own institution.");

  const otherTenant=await request("admin-a","/api/institutions/college-b/finance/invoices/invoice-c/payment-link",{method:"POST"});
  assert.equal(otherTenant.status,403,"An administrator cannot use another institution's membership.");

  features.delete("college-a:finance");
  const disabled=await request("student-a","/api/institutions/college-a/finance/invoices/invoice-a/payment-link",{method:"POST"});
  assert.equal(disabled.status,403,"Payment links must be blocked when the finance feature is not entitled.");
});
