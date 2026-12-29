import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { DatabaseSync } from "node:sqlite";
import { registerInstitutionFeeWaivers } from "../server/institution-fee-waivers.js";

async function setup(t) {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE);
    CREATE TABLE institutions(id TEXT PRIMARY KEY,name TEXT NOT NULL);
    CREATE TABLE institution_memberships(id TEXT PRIMARY KEY,institution_id TEXT,user_id TEXT,role TEXT,status TEXT);
    CREATE TABLE institution_fee_invoices(id TEXT PRIMARY KEY,institution_id TEXT,student_user_id TEXT,fee_head TEXT,amount_paise INTEGER,status TEXT,updated_at TEXT);
    CREATE TABLE institution_fee_payments(id TEXT PRIMARY KEY,institution_id TEXT,invoice_id TEXT,student_user_id TEXT,amount_paise INTEGER);
    CREATE TABLE institution_fee_refund_requests(id TEXT PRIMARY KEY,institution_id TEXT,invoice_id TEXT,student_user_id TEXT,amount_paise INTEGER,status TEXT);
    INSERT INTO users VALUES('admin-a','a@example.test'),('admin-b','b@example.test'),('student-a','student@example.test');
    INSERT INTO institutions VALUES('college-a','College A');
    INSERT INTO institution_memberships VALUES
      ('ma','college-a','admin-a','institution_admin','active'),
      ('mb','college-a','admin-b','institution_admin','active'),
      ('ms','college-a','student-a','student','active');
    INSERT INTO institution_fee_invoices VALUES('invoice-a','college-a','student-a','Tuition',10000,'unpaid',NULL);
    INSERT INTO institution_fee_payments VALUES('payment-a','college-a','invoice-a','student-a',2000);
  `);
  const app = express();
  app.use(express.json());
  app.use((req,res,next)=>{req.user={id:req.get("x-user")||""};next();});
  const auth=(req,res,next)=>req.user.id?next():res.status(401).end();
  const pass=(_req,_res,next)=>next();
  const member=(userId,institutionId)=>database.prepare("SELECT role,status FROM institution_memberships WHERE user_id=? AND institution_id=?").get(userId,institutionId)||null;
  registerInstitutionFeeWaivers({app,database,requireAuth:auth,requireMfaProduction:pass,enforceSameOrigin:pass,getInstitutionMembership:member,hasInstitutionFeature:()=>true});
  app.use((error,_req,res,_next)=>res.status(500).json({success:false,message:error.message}));
  const server=app.listen(0,"127.0.0.1");
  await new Promise(resolve=>server.once("listening",resolve));
  const request=(user,path,options={})=>fetch("http://127.0.0.1:"+server.address().port+path,{
    ...options,headers:{"content-type":"application/json","x-user":user,...(options.headers||{})}
  });
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));database.close();});
  return {database,request};
}

test("fee waiver requests reserve balances and require a different institution administrator to approve",async t=>{
  const {database,request}=await setup(t);
  const create=await request("admin-a","/api/institutions/college-a/finance/invoices/invoice-a/waivers",{
    method:"POST",headers:{"Idempotency-Key":"waiver-request-0001"},
    body:JSON.stringify({amountPaise:4000,category:"merit",reason:"Merit award for strong academic performance.",idempotencyKey:"waiver-request-0001"})
  });
  assert.equal(create.status,201);
  const created=await create.json();
  const overbook=await request("admin-a","/api/institutions/college-a/finance/invoices/invoice-a/waivers",{
    method:"POST",headers:{"Idempotency-Key":"waiver-request-0002"},
    body:JSON.stringify({amountPaise:5000,category:"need_based",reason:"Need based assistance for this student.",idempotencyKey:"waiver-request-0002"})
  });
  assert.equal(overbook.status,409,"pending waiver reservations must prevent over-allocation");
  const selfReview=await request("admin-a","/api/institutions/college-a/finance/waivers/"+created.waiver.id,{
    method:"PATCH",body:JSON.stringify({status:"approved",reviewNote:"Reviewed"})
  });
  assert.equal(selfReview.status,403,"requesters cannot approve their own waiver");
  const approve=await request("admin-b","/api/institutions/college-a/finance/waivers/"+created.waiver.id,{
    method:"PATCH",body:JSON.stringify({status:"approved",reviewNote:"Verified award eligibility"})
  });
  assert.equal(approve.status,200);
  const result=await approve.json();
  assert.equal(result.waiver.invoiceStatus,"partial");
  assert.equal(result.balance.outstandingPaise,4000);
  assert.equal(database.prepare("SELECT status FROM institution_fee_invoices WHERE id='invoice-a'").get().status,"partial");
  const list=await request("admin-b","/api/institutions/college-a/finance/waivers");
  const listed=await list.json();
  assert.equal(listed.waivers[0].status,"approved");
  assert.equal(listed.waivers[0].amountPaise,4000);
});

test("fee waiver requests are institution-scoped and idempotent",async t=>{
  const {request}=await setup(t);
  const payload={amountPaise:1000,category:"government_scheme",reason:"Approved government scheme support.",idempotencyKey:"waiver-request-0003"};
  const first=await request("admin-a","/api/institutions/college-a/finance/invoices/invoice-a/waivers",{
    method:"POST",headers:{"Idempotency-Key":payload.idempotencyKey},body:JSON.stringify(payload)
  });
  assert.equal(first.status,201);
  const duplicate=await request("admin-a","/api/institutions/college-a/finance/invoices/invoice-a/waivers",{
    method:"POST",headers:{"Idempotency-Key":payload.idempotencyKey},body:JSON.stringify(payload)
  });
  assert.equal(duplicate.status,200);
  assert.equal((await duplicate.json()).duplicate,true);
  const foreign=await request("admin-a","/api/institutions/other-college/finance/invoices/invoice-a/waivers",{
    method:"POST",headers:{"Idempotency-Key":"waiver-request-0004"},body:JSON.stringify({...payload,idempotencyKey:"waiver-request-0004"})
  });
  assert.equal(foreign.status,403);
});
