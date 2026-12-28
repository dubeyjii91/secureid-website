import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createSessionRepository } from "../server/repositories/session-repository.js";

function fixture() {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL, role TEXT NOT NULL);
    CREATE TABLE sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      mfa_verified_until INTEGER NOT NULL DEFAULT 0,
      trusted_until INTEGER NOT NULL DEFAULT 0,
      user_agent TEXT,
      ip_hash TEXT,
      last_seen_at INTEGER
    );
    INSERT INTO users (id, email, role) VALUES ('user-1', 'one@example.test', 'user');
  `);
  return { database, repository: createSessionRepository(database) };
}

test("creates a session and returns its authentication principal", async () => {
  const { database, repository } = fixture();
  await repository.create({
    tokenHash: "hash-1", userId: "user-1", expiresAt: 5000,
    createdAt: 1000, userAgent: "test-agent", ipHash: "ip-hash", lastSeenAt: 1000,
  });
  const row = await repository.findForAuthentication("hash-1");
  assert.equal(row.id, "user-1");
  assert.equal(row.email, "one@example.test");
  assert.equal(row.token_hash, "hash-1");
  database.close();
});

test("lists sessions in last-seen order and updates activity", async () => {
  const { database, repository } = fixture();
  for (const [tokenHash, createdAt, lastSeenAt] of [["older", 1, 10], ["newer", 2, 20]]) {
    await repository.create({ tokenHash, userId: "user-1", expiresAt: 5000, createdAt, userAgent: null, ipHash: null, lastSeenAt });
  }
  const rows = await repository.listForUser("user-1");
  assert.deepEqual(rows.map((row) => row.tokenHash), ["newer", "older"]);
  assert.equal(await repository.touch("older", 30), 1);
  assert.equal((await repository.listForUser("user-1"))[0].tokenHash, "older");
  database.close();
});

test("revokes one session, other sessions, and expired sessions with counts", async () => {
  const { database, repository } = fixture();
  for (const tokenHash of ["keep", "revoke", "expired"]) {
    await repository.create({ tokenHash, userId: "user-1", expiresAt: tokenHash === "expired" ? 5 : 5000, createdAt: 1, userAgent: null, ipHash: null, lastSeenAt: 1 });
  }
  assert.equal(await repository.revokeByTokenHashAndUser("revoke", "user-1"), 1);
  assert.equal(await repository.revokeOthers("user-1", "keep"), 0);
  assert.equal(await repository.deleteExpired(10), 1);
  assert.equal(await repository.deleteByTokenHash("keep"), 1);
  assert.equal((await repository.listForUser("user-1")).length, 0);
  database.close();
});

test("deletes all sessions belonging to a suspended or deleted account", async () => {
  const { database, repository } = fixture();
  await repository.create({ tokenHash: "a", userId: "user-1", expiresAt: 5000, createdAt: 1, userAgent: null, ipHash: null, lastSeenAt: 1 });
  await repository.create({ tokenHash: "b", userId: "user-1", expiresAt: 5000, createdAt: 2, userAgent: null, ipHash: null, lastSeenAt: 2 });
  assert.equal(await repository.deleteByUserId("user-1"), 2);
  assert.equal((await repository.listForUser("user-1")).length, 0);
  database.close();
});
