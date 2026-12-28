import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createAccountSecurityRepository } from "../server/repositories/account-security-repository.js";

function fixture() {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT, created_at INTEGER, password_changed_at INTEGER);
    CREATE TABLE mfa_recovery_codes (id TEXT, user_id TEXT, used_at INTEGER, created_at INTEGER);
    CREATE TABLE sessions (user_id TEXT, expires_at INTEGER);
    CREATE TABLE secure_shares (user_id TEXT, revoked_at INTEGER, expires_at TEXT);
    CREATE TABLE secure_documents (user_id TEXT, deleted_at INTEGER);
    CREATE TABLE privacy_settings (user_id TEXT PRIMARY KEY, security_alerts INTEGER, login_notifications INTEGER, share_notifications INTEGER, analytics INTEGER, updated_at INTEGER);
    CREATE TABLE wallet_settings (user_id TEXT PRIMARY KEY, locked INTEGER);
    CREATE TABLE security_notifications (id TEXT, user_id TEXT, type TEXT, title TEXT, message TEXT, created_at INTEGER, read_at INTEGER);
    CREATE TABLE failed_auth_attempts (email_hash TEXT, reason TEXT, created_at INTEGER);
    CREATE TABLE security_events (user_id TEXT, event_type TEXT, created_at INTEGER, user_agent TEXT);
  `);
  return { database, repository: createAccountSecurityRepository(database) };
}

test("account summary and dashboard data are scoped to the requested account", async () => {
  const { database, repository } = fixture();
  database.prepare("INSERT INTO users VALUES ('u1','one@example.test',100,200)").run();
  database.prepare("INSERT INTO mfa_recovery_codes VALUES ('r1','u1',NULL,300),('r2','u1',400,250)").run();
  database.prepare("INSERT INTO sessions VALUES ('u1',5000),('u1',50),('u2',5000)").run();
  database.prepare("INSERT INTO secure_shares VALUES ('u1',NULL,'2030-01-01'),('u1',1,'2030-01-01')").run();
  database.prepare("INSERT INTO secure_documents VALUES ('u1',NULL),('u1',1),('u2',NULL)").run();
  database.prepare("INSERT INTO privacy_settings VALUES ('u1',1,0,1,0,700)").run();
  database.prepare("INSERT INTO wallet_settings VALUES ('u1',0)").run();
  const summary = await repository.getAccountSummary("u1");
  assert.equal(summary.user.email, "one@example.test");
  assert.equal(Number(summary.recovery.total), 2);
  assert.equal(Number(summary.recovery.remaining), 1);
  const dashboard = await repository.getDashboardData("u1", 1000);
  assert.equal(dashboard.sessionCount, 1);
  assert.equal(dashboard.activeShares, 1);
  assert.equal(Number(dashboard.docs.n), 1);
  assert.equal(dashboard.privacy.analytics, 0);
  assert.equal(dashboard.wallet.locked, 0);
  database.close();
});

test("notification listing and read updates cannot cross account boundaries", async () => {
  const { database, repository } = fixture();
  database.prepare("INSERT INTO security_notifications VALUES ('n1','u1','LOGIN','Title','Message',10,NULL),('n2','u2','LOGIN','Other','Message',20,NULL)").run();
  assert.equal((await repository.listNotifications("u1")).length, 1);
  assert.equal(await repository.markNotificationRead("u1", "n2", 99), 0);
  assert.equal(await repository.markNotificationRead("u1", "n1", 99), 1);
  assert.equal(database.prepare("SELECT read_at FROM security_notifications WHERE id='n1'").get().read_at, 99);
  database.close();
});

test("privacy settings upsert and authentication monitoring preserve expected fields", async () => {
  const { database, repository } = fixture();
  await repository.savePrivacySettings("u1", [1, 0, 1, 0], 123);
  await repository.savePrivacySettings("u1", [0, 1, 0, 1], 456);
  assert.deepEqual(await repository.getPrivacySettings("u1"), {
    security_alerts: 0, login_notifications: 1, share_notifications: 0, analytics: 1, updatedAt: 456
  });
  database.prepare("INSERT INTO failed_auth_attempts VALUES ('hash','invalid_credentials',100),('hash','mfa_invalid',110),('other','invalid_credentials',120)").run();
  database.prepare("INSERT INTO security_events VALUES ('u1','LOGIN_FAILED',130,'browser'),('u2','LOGIN_SUCCESS',140,'other')").run();
  const monitor = await repository.getAuthMonitoring("u1", "hash", 90);
  assert.equal(monitor.failures.length, 2);
  assert.equal(monitor.events.length, 1);
  database.close();
});

test("requires a synchronous SQLite-compatible database adapter", () => {
  assert.throws(() => createAccountSecurityRepository(null), /synchronous SQLite-compatible database/);
});
