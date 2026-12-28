import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresStudentLifecycleRepository } from "../server/repositories/student-lifecycle-repository.js";

function poolFixture({failAudit=false}={}) {
  const calls=[];
  const client={
    async query(sql,values=[]) {
      calls.push({scope:"client",sql,values});
      if(failAudit && sql.includes("institution_student_lifecycle_audit")) throw new Error("audit insert rejected");
      if(sql.startsWith("UPDATE institution_student_guardians")) return {rowCount:1,rows:[]};
      if(sql.startsWith("DELETE FROM institution_student_guardians")) return {rowCount:1,rows:[]};
      return {rowCount:1,rows:[]};
    },
    release(){calls.push({scope:"release"});}
  };
  const pool={
    calls,
    async query(sql,values=[]) {
      calls.push({scope:"pool",sql,values});
      if(sql.startsWith("SELECT id,status")) return {rowCount:1,rows:[{id:"membership-1",status:"active"}]};
      if(sql.startsWith("SELECT id,full_name")) return {rowCount:0,rows:[]};
      if(sql.startsWith("SELECT h.id")) return {rowCount:0,rows:[]};
      return {rowCount:0,rows:[]};
    },
    async connect(){calls.push({scope:"connect"});return client;}
  };
  return pool;
}

test("PostgreSQL student lifecycle reads use parameterized async queries and tenant scope",async()=>{
  const pool=poolFixture();
  const repository=createPostgresStudentLifecycleRepository(pool);
  assert.deepEqual(await repository.findActiveStudent("college-1","student-1"),{id:"membership-1",status:"active"});
  assert.deepEqual(await repository.listGuardians("college-1","student-1"),[]);
  assert.deepEqual(await repository.listStatusHistory("college-1","student-1"),[]);
  for(const call of pool.calls.filter(item=>item.scope==="pool")) {
    assert.match(call.sql,/\$1/);
    assert.deepEqual(call.values.slice(0,2),["college-1","student-1"]);
  }
});

test("PostgreSQL guardian creation commits guardian and audit in one transaction",async()=>{
  const pool=poolFixture();
  const repository=createPostgresStudentLifecycleRepository(pool);
  await repository.createGuardian({guardianId:"g1",auditId:"a1",institutionId:"college-1",studentUserId:"student-1",actorUserId:"admin-1",value:{fullName:"Parent",relationship:"parent",email:"parent@example.test",phone:null,isPrimary:1},timestamp:"2026-01-01T00:00:00.000Z"});
  const sql=pool.calls.filter(item=>item.scope==="client").map(item=>item.sql);
  assert.equal(sql.length,4);
  assert.equal(sql[0],"BEGIN");
  assert.equal(sql[3],"COMMIT");
  assert.match(sql[1],/INSERT INTO institution_student_guardians/);
  assert.match(sql[2],/INSERT INTO institution_student_lifecycle_audit/);
  assert.equal(pool.calls.at(-1).scope,"release");
});

test("PostgreSQL guardian audit failure rolls back the data mutation",async()=>{
  const pool=poolFixture({failAudit:true});
  const repository=createPostgresStudentLifecycleRepository(pool);
  await assert.rejects(repository.createGuardian({guardianId:"g1",auditId:"a1",institutionId:"college-1",studentUserId:"student-1",actorUserId:"admin-1",value:{fullName:"Parent",relationship:"parent",email:"parent@example.test",phone:null,isPrimary:1},timestamp:"2026-01-01T00:00:00.000Z"}),/audit insert rejected/);
  const sql=pool.calls.filter(item=>item.scope==="client").map(item=>item.sql);
  assert.equal(sql[0],"BEGIN");
  assert.match(sql[1],/INSERT INTO institution_student_guardians/);
  assert.match(sql[2],/INSERT INTO institution_student_lifecycle_audit/);
  assert.equal(sql[3],"ROLLBACK");
  assert.equal(pool.calls.at(-1).scope,"release");
});

test("PostgreSQL guardian updates and deletes report tenant-scoped row counts",async()=>{
  const pool=poolFixture();
  const repository=createPostgresStudentLifecycleRepository(pool);
  const common={guardianId:"g1",auditId:"a1",institutionId:"college-1",studentUserId:"student-1",actorUserId:"admin-1",timestamp:"2026-01-01T00:00:00.000Z"};
  const updated=await repository.updateGuardian({...common,value:{fullName:"Updated",relationship:"parent",email:"parent@example.test",phone:null,isPrimary:0}});
  const deleted=await repository.deleteGuardian(common);
  assert.equal(updated.changes,1);
  assert.equal(deleted.changes,1);
});
