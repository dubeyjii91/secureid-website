import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresAccountSecurityRepository } from "../server/repositories/account-security-repository.js";

function fixture() {
  const calls = [];
  const pool = {
    calls,
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (sql.includes("COUNT(*) AS n FROM sessions")) return { rows: [{ n: "2" }] };
      if (sql.includes("FROM secure_shares")) return { rows: [{ expires_at: "2030-01-01" }] };
      if (sql.includes("FROM secure_documents")) return { rows: [{ n: "4" }] };
      if (sql.includes("FROM users")) return { rows: [{ email: "user@example.test", createdAt: 10 }] };
      if (sql.includes("FROM mfa_recovery_codes")) return { rows: [{ total: "3", remaining: "2" }] };
      if (sql.includes("FROM privacy_settings")) return { rows: [{ analytics: 0 }] };
      if (sql.includes("FROM wallet_settings")) return { rows: [{ locked: 0 }] };
      if (sql.includes("FROM failed_auth_attempts")) return { rows: [{ reason: "invalid", count: "1" }] };
      if (sql.includes("FROM security_events")) return { rows: [{ eventType: "LOGIN_SUCCESS" }] };
      return { rows: [], rowCount: 1 };
    },
  };
  return { pool, repository: createPostgresAccountSecurityRepository(pool) };
}

test("PostgreSQL account summary and dashboard return scoped aggregate data", async () => {
  const { pool, repository } = fixture();
  const summary = await repository.getAccountSummary("user-1");
  assert.equal(summary.user.email, "user@example.test");
  assert.equal(summary.recovery.total, "3");
  const dashboard = await repository.getDashboardData("user-1", Date.parse("2028-01-01"));
  assert.equal(dashboard.sessionCount, 2);
  assert.equal(dashboard.activeShares, 1);
  assert.equal(dashboard.docs.n, "4");
  assert.equal(pool.calls.every((call) => call.values.includes("user-1")), true);
});

test("PostgreSQL notifications and privacy updates are parameterized and account-scoped", async () => {
  const { pool, repository } = fixture();
  await repository.listNotifications("user-1");
  assert.equal(await repository.markNotificationRead("user-1", "notice-2", 99), 1);
  await repository.savePrivacySettings("user-1", [1, 0, 1, 0], 99);
  assert.ok(pool.calls.every((call) => call.sql.includes("$1")));
  assert.deepEqual(pool.calls.at(-1).values, ["user-1", 1, 0, 1, 0, 99]);
});

test("PostgreSQL auth monitoring separates hashed identity failures from account events", async () => {
  const { repository } = fixture();
  const result = await repository.getAuthMonitoring("user-1", "email-hash", 50);
  assert.equal(result.failures[0].reason, "invalid");
  assert.equal(result.events[0].eventType, "LOGIN_SUCCESS");
});

test("PostgreSQL account security repository requires a query-capable pool", () => {
  assert.throws(() => createPostgresAccountSecurityRepository(null), /query\(\)/);
});
