import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createRateLimitRepository } from "../server/repositories/rate-limit-repository.js";

function fixture() {
  const database = new DatabaseSync(":memory:");
  database.exec("CREATE TABLE rate_limits (bucket_key TEXT PRIMARY KEY, hits INTEGER NOT NULL, reset_at INTEGER NOT NULL)");
  return { database, repository: createRateLimitRepository(database) };
}

test("allows requests up to the configured limit and rejects without growing the counter", async () => {
  const { database, repository } = fixture();
  const options = { key: "login:client", now: 1000, windowMs: 60000, maxHits: 2 };
  assert.deepEqual(await repository.consume(options), { allowed: true, hits: 1, resetAt: 61000 });
  assert.deepEqual(await repository.consume(options), { allowed: true, hits: 2, resetAt: 61000 });
  assert.deepEqual(await repository.consume(options), { allowed: false, hits: 2, resetAt: 61000 });
  assert.deepEqual(await repository.consume(options), { allowed: false, hits: 2, resetAt: 61000 });
  database.close();
});

test("starts a fresh window after expiry", async () => {
  const { database, repository } = fixture();
  await repository.consume({ key: "otp:user", now: 1000, windowMs: 100, maxHits: 1 });
  assert.deepEqual(await repository.consume({ key: "otp:user", now: 1100, windowMs: 100, maxHits: 1 }), { allowed: true, hits: 1, resetAt: 1200 });
  database.close();
});

test("keeps independent identities isolated", async () => {
  const { database, repository } = fixture();
  const common = { now: 500, windowMs: 1000, maxHits: 1 };
  assert.equal((await repository.consume({ ...common, key: "ip:a" })).allowed, true);
  assert.equal((await repository.consume({ ...common, key: "ip:b" })).allowed, true);
  assert.equal((await repository.consume({ ...common, key: "ip:a" })).allowed, false);
  database.close();
});

test("requires a database-compatible dependency", () => {
  assert.throws(() => createRateLimitRepository(null), /synchronous SQLite-compatible database/);
});
