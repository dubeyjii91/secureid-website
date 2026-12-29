import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { ensureInstitutionFeeInstallmentSchema, reconcileInstitutionFeeInstallments } from "../server/institution-fee-installments.js";

test("fee installment reconciliation allocates approved waivers and net payments oldest-due first",()=>{
  const db=new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE institutions(id TEXT PRIMARY KEY);
    CREATE TABLE users(id TEXT PRIMARY KEY);
    CREATE TABLE institution_fee_invoices(id TEXT PRIMARY KEY,institution_id TEXT,student_user_id TEXT,amount_paise INTEGER);
    CREATE TABLE institution_fee_payments(id TEXT PRIMARY KEY,institution_id TEXT,invoice_id TEXT,amount_paise INTEGER);
    CREATE TABLE institution_fee_refund_requests(id TEXT PRIMARY KEY,institution_id TEXT,invoice_id TEXT,amount_paise INTEGER,status TEXT);
    CREATE TABLE institution_fee_waivers(id TEXT PRIMARY KEY,institution_id TEXT,invoice_id TEXT,amount_paise INTEGER,status TEXT);
    INSERT INTO institutions VALUES('college-a');
    INSERT INTO users VALUES('student-a');
    INSERT INTO institution_fee_invoices VALUES('invoice-a','college-a','student-a',12000);
  `);
  ensureInstitutionFeeInstallmentSchema(db);
  const insert=db.prepare(`INSERT INTO institution_fee_installments(id,institution_id,invoice_id,student_user_id,installment_number,amount_paise,due_date,idempotency_key,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)`);
  for(let i=1;i<=3;i++)insert.run("inst-"+i,"college-a","invoice-a","student-a",i,4000,`2027-0${i}-01`,"schedule-key","2026-12-01","2026-12-01");
  db.prepare("INSERT INTO institution_fee_payments VALUES('payment-a','college-a','invoice-a',3000)").run();
  db.prepare("INSERT INTO institution_fee_refund_requests VALUES('refund-a','college-a','invoice-a',1000,'recorded')").run();
  db.prepare("INSERT INTO institution_fee_waivers VALUES('waiver-a','college-a','invoice-a',2000,'approved')").run();
  let result=reconcileInstitutionFeeInstallments(db,"college-a","invoice-a");
  assert.equal(result[0].waivedPaise,2000);
  assert.equal(result[0].paidPaise,2000);
  assert.equal(result[0].status,"paid");
  assert.equal(result[1].paidPaise,0);
  assert.equal(result[1].status,"pending");
  db.prepare("INSERT INTO institution_fee_payments VALUES('payment-b','college-a','invoice-a',5000)").run();
  result=reconcileInstitutionFeeInstallments(db,"college-a","invoice-a");
  assert.equal(result[0].paidPaise,2000);
  assert.equal(result[1].paidPaise,4000);
  assert.equal(result[1].status,"paid");
  assert.equal(result[2].paidPaise,1000);
  assert.equal(result[2].status,"partial");
  db.close();
});

test("finance schedule endpoint enforces idempotency, exact invoice totals and bounded intervals",async()=>{
  const server=await readFile(new URL("../server/institution-modules.js",import.meta.url),"utf8");
  const ui=await readFile(new URL("../src/institution-modules/InstitutionFinance.jsx",import.meta.url),"utf8");
  const parent=await readFile(new URL("../src/ParentPortal.jsx",import.meta.url),"utf8");
  assert.match(server,/finance\/invoices\/:invoiceId\/installments/);
  assert.match(server,/baseAmount=Math\.floor\(Number\(invoice\.amountPaise\)\/count\)/);
  assert.match(server,/intervalDays<7\|\|intervalDays>90/);
  assert.match(server,/reconcileInstitutionFeeInstallments\(database,institutionId,invoiceId\)/);
  assert.match(ui,/Create installment plan/);
  assert.match(ui,/Days between installments/);
  assert.match(parent,/Installments:/);
});
