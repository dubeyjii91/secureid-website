import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresRateLimitRepository } from "../server/repositories/rate-limit-repository.js";

test("PostgreSQL rate limiter uses atomic bounded upsert and returns reset metadata",async()=>{
  const calls=[];
  const pool={async query(sql,values){calls.push({sql,values});return {rows:[{hits:2,resetAt:"61000"}]};}};
  const repository=createPostgresRateLimitRepository(pool);
  assert.deepEqual(await repository.consume({key:"login:ip",now:1000,windowMs:60000,maxHits:2}),{allowed:true,hits:2,resetAt:61000});
  assert.match(calls[0].sql,/ON CONFLICT \(bucket_key\) DO UPDATE/);
  assert.match(calls[0].sql,/RETURNING hits/);
  assert.deepEqual(calls[0].values,["login:ip",61000,1000,2]);
});

test("PostgreSQL rate limiter caps denied hit counts",async()=>{
  const pool={async query(){return {rows:[{hits:9,resetAt:2000}]};}};
  const repository=createPostgresRateLimitRepository(pool);
  assert.deepEqual(await repository.consume({key:"otp:user",now:1000,windowMs:1000,maxHits:3}),{allowed:false,hits:3,resetAt:2000});
});

test("PostgreSQL rate limiter rejects a missing pool",()=>{
  assert.throws(()=>createPostgresRateLimitRepository(null),/PostgreSQL pool/);
});
