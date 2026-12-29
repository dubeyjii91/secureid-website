import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createAdmissionAuditRepository, createPostgresAdmissionAuditRepository } from "../server/repositories/admission-audit-repository.js";

test("SQLite admission audit repository persists normalized events", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE institution_admission_audit(id TEXT PRIMARY KEY,request_id TEXT NOT NULL,institution_id TEXT NOT NULL,actor_user_id TEXT NOT NULL,action TEXT NOT NULL,from_status TEXT,to_status TEXT,note TEXT,created_at TEXT NOT NULL)");
  const repository = createAdmissionAuditRepository(db, { id: () => "audit-1" });
  repository.append({ requestId:"request-1", institutionId:"college-1", actorUserId:"student-1", action:"submitted", toStatus:"submitted", createdAt:"2026-12-29T00:00:00.000Z" });
  assert.deepEqual({ ...db.prepare("SELECT id,request_id,institution_id,actor_user_id,action,from_status,to_status,note,created_at FROM institution_admission_audit").get() }, {
    id:"audit-1",request_id:"request-1",institution_id:"college-1",actor_user_id:"student-1",action:"submitted",from_status:null,to_status:"submitted",note:null,created_at:"2026-12-29T00:00:00.000Z"
  });
  assert.throws(() => repository.append({ action:"submitted" }), /require request/);
  db.close();
});

test("PostgreSQL admission audit repository uses parameterized async inserts", async () => {
  const calls=[];
  const client={query:async (sql,values)=>{calls.push({sql,values});return {rowCount:1};}};
  const repository=createPostgresAdmissionAuditRepository(client,{id:()=>"audit-pg-1"});
  const result=await repository.append({requestId:"r",institutionId:"i",actorUserId:"u",action:"approved",fromStatus:"submitted",toStatus:"approved",note:"ok",createdAt:"2026-12-29T00:00:00.000Z"});
  assert.equal(result.rowCount,1);
  assert.match(calls[0].sql,/VALUES\(\$1,\$2,\$3,\$4,\$5,\$6,\$7,\$8,\$9\)/);
  assert.deepEqual(calls[0].values,["audit-pg-1","r","i","u","approved","submitted","approved","ok","2026-12-29T00:00:00.000Z"]);
});
