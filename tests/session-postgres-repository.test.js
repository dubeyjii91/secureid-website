import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresSessionRepository } from "../server/repositories/session-repository.js";

function poolFixture() {
  const calls=[];
  const pool={
    calls,
    async query(sql,values=[]) {
      calls.push({sql,values});
      if(sql.startsWith("SELECT s.token_hash")) return {rowCount:1,rows:[{token_hash:"hash-1",id:"user-1",email:"one@example.test",role:"user"}]};
      if(sql.startsWith('SELECT token_hash AS')) return {rowCount:1,rows:[{tokenHash:"hash-1",createdAt:1,lastSeenAt:2,expiresAt:3,trustedUntil:0,userAgent:null}]};
      if(sql.startsWith("SELECT token_hash FROM")) return {rowCount:1,rows:[{token_hash:"hash-1"}]};
      return {rowCount:1,rows:[]};
    }
  };
  return pool;
}

test("PostgreSQL session repository uses parameterized authentication and account-scoped reads",async()=>{
  const pool=poolFixture();
  const repository=createPostgresSessionRepository(pool);
  assert.equal((await repository.findForAuthentication("hash-1")).id,"user-1");
  assert.deepEqual(await repository.listForUser("user-1"),[{tokenHash:"hash-1",createdAt:1,lastSeenAt:2,expiresAt:3,trustedUntil:0,userAgent:null}]);
  assert.deepEqual(await repository.listTokenHashesForUser("user-1"),[{token_hash:"hash-1"}]);
  for(const call of pool.calls) assert.match(call.sql,/\$1/);
  assert.deepEqual(pool.calls[1].values,["user-1"]);
});

test("PostgreSQL session repository creates and updates sessions with explicit values",async()=>{
  const pool=poolFixture();
  const repository=createPostgresSessionRepository(pool);
  await repository.create({tokenHash:"hash-1",userId:"user-1",expiresAt:5000,createdAt:1000,userAgent:"agent",ipHash:"ip",lastSeenAt:1000});
  assert.equal(await repository.touch("hash-1",2000),1);
  assert.match(pool.calls[0].sql,/mfa_verified_until,trusted_until/);
  assert.deepEqual(pool.calls[0].values,["hash-1","user-1",5000,1000,"agent","ip",1000]);
});

test("PostgreSQL session revocation methods return affected row counts",async()=>{
  const pool=poolFixture();
  const repository=createPostgresSessionRepository(pool);
  assert.equal(await repository.deleteByTokenHash("hash-1"),1);
  assert.equal(await repository.deleteByUserId("user-1"),1);
  assert.equal(await repository.revokeByTokenHashAndUser("hash-1","user-1"),1);
  assert.equal(await repository.revokeOthers("user-1","keep-hash"),1);
  assert.equal(await repository.deleteExpired(100),1);
  assert.deepEqual(pool.calls.map(call=>call.values),[["hash-1"],["user-1"],["hash-1","user-1"],["user-1","keep-hash"],[100]]);
});

test("PostgreSQL session repository rejects a missing pool",()=>{
  assert.throws(()=>createPostgresSessionRepository(null),/PostgreSQL pool/);
});
