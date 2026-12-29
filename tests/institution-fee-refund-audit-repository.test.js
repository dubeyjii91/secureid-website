import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createInstitutionFeeRefundAuditRepository, createPostgresInstitutionFeeRefundAuditRepository } from "../server/repositories/institution-fee-refund-audit-repository.js";

test("SQLite fee refund audit repository persists normalized audit events",()=>{
 const db=new DatabaseSync(":memory:");
 try{
  const repo=createInstitutionFeeRefundAuditRepository(db,{id:()=>"refund-audit-1"});
  db.exec("CREATE TABLE institution_fee_refund_audit(id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,refund_id TEXT NOT NULL,actor_user_id TEXT NOT NULL,action TEXT NOT NULL,details_json TEXT NOT NULL,created_at TEXT NOT NULL)");
  assert.equal(repo.append({institutionId:"college-1",refundId:"refund-1",actorUserId:"finance-1",action:"refund_requested",details:{amountPaise:2500},createdAt:"2026-12-29T00:00:00.000Z"}).changes,1);
  const row=db.prepare("SELECT * FROM institution_fee_refund_audit").get();
  assert.deepEqual({...row},{id:"refund-audit-1",institution_id:"college-1",refund_id:"refund-1",actor_user_id:"finance-1",action:"refund_requested",details_json:'{"amountPaise":2500}',created_at:"2026-12-29T00:00:00.000Z"});
  assert.throws(()=>repo.append({institutionId:"college-1"}),/require institution, refund, actor, action and timestamp/);
 }finally{db.close();}
});

test("PostgreSQL fee refund audit repository uses bound parameters",async()=>{
 const calls=[],client={query:async(...args)=>{calls.push(args);return {rowCount:1};}};
 const repo=createPostgresInstitutionFeeRefundAuditRepository(client,{id:()=>"pg-refund-audit"});
 const result=await repo.append({institutionId:"college-1",refundId:"refund-1",actorUserId:"finance-1",action:"refund_recorded",details:{reference:"UPI-123"},createdAt:"2026-12-29T00:00:00.000Z"});
 assert.equal(result.rowCount,1);
 assert.match(calls[0][0],/VALUES\\(\\$1,\\$2,\\$3,\\$4,\\$5,\\$6,\\$7\\)/);
 assert.deepEqual(calls[0][1],["pg-refund-audit","college-1","refund-1","finance-1","refund_recorded",'{"reference":"UPI-123"}',"2026-12-29T00:00:00.000Z"]);
});
