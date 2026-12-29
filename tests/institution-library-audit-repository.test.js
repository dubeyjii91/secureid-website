import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createInstitutionLibraryAuditRepository, createPostgresInstitutionLibraryAuditRepository } from "../server/repositories/institution-library-audit-repository.js";

test("SQLite library audit repository lazily persists events with optional entity ids",()=>{
 const db=new DatabaseSync(":memory:");
 try{
  const repo=createInstitutionLibraryAuditRepository(db,{id:()=>"library-audit-1"});
  db.exec("CREATE TABLE institution_library_audit(id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,actor_user_id TEXT NOT NULL,action TEXT NOT NULL,entity_id TEXT,details_json TEXT NOT NULL,created_at TEXT NOT NULL)");
  assert.equal(repo.append({institutionId:"school-1",actorUserId:"admin-1",action:"book_created",details:{title:"Math"},createdAt:"2026-12-29T00:00:00.000Z"}).changes,1);
  const row=db.prepare("SELECT * FROM institution_library_audit").get();
  assert.deepEqual({...row},{id:"library-audit-1",institution_id:"school-1",actor_user_id:"admin-1",action:"book_created",entity_id:null,details_json:'{"title":"Math"}',created_at:"2026-12-29T00:00:00.000Z"});
  assert.throws(()=>repo.append({institutionId:"school-1"}),/require institution, actor, action and timestamp/);
 }finally{db.close();}
});

test("PostgreSQL library audit repository uses bound parameters",async()=>{
 const calls=[],client={query:async(...args)=>{calls.push(args);return {rowCount:1};}};
 const repo=createPostgresInstitutionLibraryAuditRepository(client,{id:()=>"pg-library-audit"});
 const result=await repo.append({institutionId:"school-1",actorUserId:"admin-1",action:"book_updated",entityId:"book-1",details:{status:"active"},createdAt:"2026-12-29T00:00:00.000Z"});
 assert.equal(result.rowCount,1);
 assert.match(calls[0][0],/VALUES\(\$1,\$2,\$3,\$4,\$5,\$6,\$7\)/);
 assert.deepEqual(calls[0][1],["pg-library-audit","school-1","admin-1","book_updated","book-1",'{"status":"active"}',"2026-12-29T00:00:00.000Z"]);
});
