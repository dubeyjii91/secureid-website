import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createAuthLockoutRepository } from "../server/repositories/auth-lockout-repository.js";

function fixture() {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE failed_auth_attempts (id TEXT PRIMARY KEY, email_hash TEXT NOT NULL, ip_hash TEXT NOT NULL, created_at INTEGER NOT NULL, reason TEXT);
    CREATE TABLE auth_lockouts (email_hash TEXT PRIMARY KEY, failed_count INTEGER NOT NULL, first_failed_at INTEGER NOT NULL, last_failed_at INTEGER NOT NULL, locked_until INTEGER NOT NULL);
  `);
  return { database, repository: createAuthLockoutRepository(database) };
}

test("records failures and locks an identity at the configured threshold", async () => {
  const { database, repository } = fixture();
  const options = { emailHash: "email-hash", ipHash: "ip-hash", reason: "invalid_credentials", windowMs: 1000, threshold: 2, lockDurationMs: 5000 };
  assert.deepEqual(await repository.recordFailure({ ...options, id: "f1", now: 100 }), { count: 1, lockedUntil: 0 });
  assert.deepEqual(await repository.recordFailure({ ...options, id: "f2", now: 200 }), { count: 2, lockedUntil: 5200 });
  assert.equal((await repository.get("email-hash")).failed_count, 2);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM failed_auth_attempts").get().n, 2);
  database.close();
});

test("starts a new failure window after expiry and clears lock state", async () => {
  const { database, repository } = fixture();
  const options = { emailHash: "email-hash", ipHash: "ip-hash", reason: "mfa_invalid", windowMs: 100, threshold: 2, lockDurationMs: 500 };
  await repository.recordFailure({ ...options, id: "f1", now: 100 });
  assert.deepEqual(await repository.recordFailure({ ...options, id: "f2", now: 201 }), { count: 1, lockedUntil: 0 });
  assert.equal(await repository.clear("email-hash"), 1);
  assert.equal(await repository.get("email-hash"), undefined);
  database.close();
});

test("rolls back failed audit and lockout writes together", async () => {
  const { database, repository } = fixture();
  await repository.recordFailure({ id: "f1", emailHash: "email-hash", ipHash: "ip-hash", now: 100, reason: "invalid_credentials", windowMs: 1000, threshold: 6, lockDurationMs: 500 });
  await assert.rejects(repository.recordFailure({ id: "f1", emailHash: "email-hash", ipHash: "ip-hash", now: 200, reason: "invalid_credentials", windowMs: 1000, threshold: 6, lockDurationMs: 500 }));
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM failed_auth_attempts").get().n, 1);
  assert.equal((await repository.get("email-hash")).failed_count, 1);
  database.close();
});

test("requires a synchronous SQLite-compatible database", () => {
  assert.throws(() => createAuthLockoutRepository(null), /synchronous SQLite-compatible database/);
});
