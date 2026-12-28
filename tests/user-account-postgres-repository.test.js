import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresUserAccountRepository } from "../server/repositories/user-account-repository.js";

function fixture({ token = { id: "token-1", user_id: "user-1", expires_at: 500, used_at: null }, updateCount = 1 } = {}) {
  const calls = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ scope: "client", sql, values });
      if (sql.startsWith("SELECT id,user_id,expires_at,used_at")) return { rows: token ? [token] : [] };
      if (sql.startsWith("UPDATE email_verification_tokens")) return { rowCount: updateCount, rows: [] };
      return { rowCount: 1, rows: [] };
    },
    release() { calls.push({ scope: "release" }); },
  };
  const pool = {
    calls,
    async query(sql, values = []) { calls.push({ scope: "pool", sql, values }); return { rows: [], rowCount: 1 }; },
    async connect() { calls.push({ scope: "connect" }); return client; },
  };
  return { pool, repository: createPostgresUserAccountRepository(pool) };
}

test("PostgreSQL user repository parameterizes case-insensitive account lookup and role changes", async () => {
  const { pool, repository } = fixture();
  await repository.findForLogin("TEST@example.test");
  await repository.findByEmail("TEST@example.test");
  await repository.updateEffectiveRole("user-1", "owner");
  assert.equal(pool.calls.length, 3);
  assert.ok(pool.calls.every((call) => !call.sql.includes("TEST@example.test") && call.sql.includes("$1")));
});

test("PostgreSQL email verification state is idempotent", async () => {
  const { pool, repository } = fixture();
  await repository.createVerifiedStateIfMissing("user-1", 100);
  assert.match(pool.calls[0].sql, /ON CONFLICT\(user_id\) DO NOTHING/);
  assert.deepEqual(pool.calls[0].values, ["user-1", 100]);
});

test("PostgreSQL email verification token is consumed transactionally once", async () => {
  const { pool, repository } = fixture();
  assert.deepEqual(await repository.consumeEmailVerificationToken("token-hash", 200), { userId: "user-1" });
  const statements = pool.calls.filter((call) => call.scope === "client").map((call) => call.sql);
  assert.equal(statements[0], "BEGIN");
  assert.match(statements[1], /FOR UPDATE/);
  assert.match(statements[2], /UPDATE email_verification_tokens/);
  assert.match(statements[3], /UPDATE email_verification_state/);
  assert.equal(statements[4], "COMMIT");
  assert.equal(pool.calls.at(-1).scope, "release");
});

test("PostgreSQL email verification rejects expired or concurrently consumed tokens", async () => {
  const expired = fixture({ token: { id: "t", user_id: "u", expires_at: 100, used_at: null } });
  assert.equal(await expired.repository.consumeEmailVerificationToken("hash", 100), null);
  assert.equal(expired.pool.calls.some((call) => typeof call.sql === "string" && call.sql.startsWith("UPDATE email_verification_tokens")), false);
  const consumed = fixture({ updateCount: 0 });
  assert.equal(await consumed.repository.consumeEmailVerificationToken("hash", 200), null);
  assert.equal(consumed.pool.calls.filter((call) => call.scope === "client").at(-1).sql, "ROLLBACK");
});

test("PostgreSQL user repository requires a transactional pool", () => {
  assert.throws(() => createPostgresUserAccountRepository({ query() {} }), /query\(\) and connect\(\)/);
});
