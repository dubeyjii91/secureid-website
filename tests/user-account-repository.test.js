import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createUserAccountRepository } from "../server/repositories/user-account-repository.js";

function fixture() {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT COLLATE NOCASE, password_hash TEXT, role TEXT);
    CREATE TABLE admin_account_controls (user_id TEXT PRIMARY KEY, status TEXT);
    CREATE TABLE email_verification_state (user_id TEXT PRIMARY KEY, verified_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  `);
  return { database, repository: createUserAccountRepository(database) };
}

test("finds login accounts case-insensitively and scopes account controls", async () => {
  const { database, repository } = fixture();
  database.prepare("INSERT INTO users VALUES ('u1','User@Example.test','hash','user')").run();
  database.prepare("INSERT INTO admin_account_controls VALUES ('u1','suspended'),('u2','active')").run();
  assert.equal((await repository.findForLogin("user@example.test")).id, "u1");
  assert.equal((await repository.getAccountControl("u1")).status, "suspended");
  assert.equal(await repository.getAccountControl("missing"), undefined);
  database.close();
});

test("returns verification state and updates only the selected account role", async () => {
  const { database, repository } = fixture();
  database.prepare("INSERT INTO users VALUES ('u1','one@example.test','hash','user'),('u2','two@example.test','hash','user')").run();
  database.prepare("INSERT INTO email_verification_state (user_id,verified_at,created_at,updated_at) VALUES ('u1',123,100,100)").run();
  assert.equal((await repository.getEmailVerificationState("u1")).verified_at, 123);
  assert.equal(await repository.updateEffectiveRole("u1", "owner"), 1);
  assert.equal(database.prepare("SELECT role FROM users WHERE id='u1'").get().role, "owner");
  assert.equal(database.prepare("SELECT role FROM users WHERE id='u2'").get().role, "user");
  database.close();
});

test("requires a synchronous SQLite-compatible database", () => {
  assert.throws(() => createUserAccountRepository(null), /synchronous SQLite-compatible database/);
});

test("consumes email verification tokens once and updates the matching account", async () => {
  const { database, repository } = fixture();
  database.exec("CREATE TABLE email_verification_tokens (id TEXT PRIMARY KEY, user_id TEXT, token_hash TEXT UNIQUE, expires_at INTEGER, used_at INTEGER)");
  database.prepare("INSERT INTO users VALUES ('u1','one@example.test','hash','user'),('u2','two@example.test','hash','user')").run();
  database.prepare("INSERT INTO email_verification_state (user_id,verified_at,created_at,updated_at) VALUES ('u1',NULL,100,100)").run();
  database.prepare("INSERT INTO email_verification_tokens VALUES ('t1','u1','token-hash',500,NULL),('t2','u2','expired-hash',50,NULL)").run();
  assert.deepEqual(await repository.consumeEmailVerificationToken("token-hash", 100), { userId: "u1" });
  assert.equal(await repository.consumeEmailVerificationToken("token-hash", 101), null);
  assert.equal(await repository.consumeEmailVerificationToken("expired-hash", 100), null);
  assert.equal(database.prepare("SELECT verified_at FROM email_verification_state WHERE user_id='u1'").get().verified_at, 100);
  assert.equal(database.prepare("SELECT verified_at FROM email_verification_state WHERE user_id='u2'").get(), undefined);
  database.close();
});

test("creates a verified state only when it does not already exist", async () => {
  const { database, repository } = fixture();
  await repository.createVerifiedStateIfMissing("u1", 100);
  await repository.createVerifiedStateIfMissing("u1", 200);
  assert.equal(database.prepare("SELECT verified_at FROM email_verification_state WHERE user_id='u1'").get().verified_at, 100);
  database.close();
});
