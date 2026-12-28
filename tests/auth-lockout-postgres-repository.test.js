import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresAuthLockoutRepository } from "../server/repositories/auth-lockout-repository.js";

function fixture({existing=null,failWrite=false}={}) {
  const calls=[];
  const client={
    async query(sql,values=[]){
      calls.push({scope:"client",sql,values});
      if(sql.startsWith("SELECT failed_count")) return {rows:existing?[existing]:[]};
      if(sql.trimStart().startsWith("INSERT INTO auth_lockouts")&&failWrite) throw new Error("lockout write failed");
      return {rowCount:1,rows:[]};
    },
    release(){calls.push({scope:"release"});}
  };
  const pool={
    calls,
    async query(sql,values=[]){calls.push({scope:"pool",sql,values});if(sql.startsWith("SELECT failed_count"))return {rows:existing?[existing]:[]};return {rowCount:1,rows:[]};},
    async connect(){calls.push({scope:"connect"});return client;}
  };
  return {pool,repository:createPostgresAuthLockoutRepository(pool)};
}
const options={id:"failure-1",emailHash:"email-hash",ipHash:"ip-hash",now:200,reason:"invalid_credentials",windowMs:1000,threshold:2,lockDurationMs:5000};

test("PostgreSQL lockout serializes per identity and commits failure plus threshold state",async()=>{
  const {pool,repository}=fixture({existing:{failed_count:1,first_failed_at:"100",last_failed_at:"100",locked_until:"0"}});
  assert.deepEqual(await repository.recordFailure(options),{count:2,lockedUntil:5200});
  const calls=pool.calls.filter(x=>x.scope==="client");
  assert.equal(calls[0].sql,"BEGIN");
  assert.match(calls[1].sql,/pg_advisory_xact_lock/);
  assert.match(calls[2].sql,/INSERT INTO failed_auth_attempts/);
  assert.match(calls[3].sql,/FOR UPDATE/);
  assert.match(calls[4].sql,/INSERT INTO auth_lockouts/);
  assert.equal(calls[5].sql,"COMMIT");
  assert.equal(pool.calls.at(-1).scope,"release");
});

test("PostgreSQL lockout resets an expired window and preserves transactional rollback",async()=>{
  const {pool,repository}=fixture({existing:{failed_count:8,first_failed_at:"1",last_failed_at:"90",locked_until:"0"}});
  assert.deepEqual(await repository.recordFailure({...options,now:2000}),{count:1,lockedUntil:0});
  const {pool:failedPool,repository:failedRepo}=fixture({failWrite:true});
  await assert.rejects(failedRepo.recordFailure(options),/lockout write failed/);
  assert.equal(failedPool.calls.filter(x=>x.scope==="client").at(-1).sql,"ROLLBACK");
  assert.equal(failedPool.calls.at(-1).scope,"release");
});

test("PostgreSQL lockout reads and clears by email hash",async()=>{
  const {pool,repository}=fixture({existing:{failed_count:2,first_failed_at:"100",last_failed_at:"200",locked_until:"5200"}});
  assert.equal((await repository.get("email-hash")).failed_count,2);
  assert.equal(await repository.clear("email-hash"),1);
  assert.deepEqual(pool.calls.filter(x=>x.scope==="pool").map(x=>x.values),[["email-hash"],["email-hash"]]);
});

test("PostgreSQL lockout repository requires a transactional pool",()=>{
  assert.throws(()=>createPostgresAuthLockoutRepository({query(){}}),/query\(\) and connect\(\)/);
});
