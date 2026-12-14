import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backupScript = path.join(root, "scripts", "secure-backup.mjs");
const restoreScript = path.join(root, "scripts", "secure-restore.mjs");

function execute(script, args, env) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ...env },
    timeout: 15000,
  });
}

test("restore rejects wrong keys and tampered ciphertext without changing live destination data", (t) => {
  const temp = mkdtempSync(path.join(os.tmpdir(), "secureid-restore-atomicity-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));

  const dbPath = path.join(temp, "db", "secureid.sqlite");
  const backupDir = path.join(temp, "backups");
  const documentDir = path.join(temp, "documents");
  const documentPath = path.join(documentDir, randomUUID() + ".json");
  const key = randomBytes(32).toString("base64");
  const env = {
    DATABASE_PATH: dbPath,
    BACKUP_DIR: backupDir,
    DOCUMENT_STORAGE_PATH: documentDir,
    BACKUP_ENCRYPTION_KEY: key,
  };
  mkdirSync(path.dirname(dbPath), { recursive: true });
  mkdirSync(backupDir, { recursive: true });
  mkdirSync(documentDir, { recursive: true });

  const originalDb = new DatabaseSync(dbPath);
  originalDb.exec("CREATE TABLE restore_guard (id TEXT PRIMARY KEY, value TEXT NOT NULL)");
  originalDb.prepare("INSERT INTO restore_guard (id, value) VALUES ('guard', 'before-backup')").run();
  originalDb.close();
  writeFileSync(documentPath, JSON.stringify({ marker: "before-backup" }), { mode: 0o600 });

  const backup = execute(backupScript, [], env);
  assert.equal(backup.status, 0, backup.stderr);
  const backupFile = JSON.parse(backup.stdout).file;
  assert.ok(existsSync(backupFile));

  const changedDb = new DatabaseSync(dbPath);
  changedDb.prepare("UPDATE restore_guard SET value = 'current-live-value' WHERE id = 'guard'").run();
  changedDb.close();
  writeFileSync(documentPath, JSON.stringify({ marker: "current-live-document" }));

  const assertCurrentState = () => {
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      assert.equal(db.prepare("SELECT value FROM restore_guard WHERE id = 'guard'").get().value, "current-live-value");
      assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    } finally {
      db.close();
    }
    assert.equal(JSON.parse(readFileSync(documentPath, "utf8")).marker, "current-live-document");
  };

  const wrongKey = execute(restoreScript, [backupFile], {
    ...env,
    BACKUP_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  });
  assert.notEqual(wrongKey.status, 0, "wrong encryption key must fail");
  assert.match(wrongKey.stderr, /Backup authentication failed/);
  assertCurrentState();

  const envelope = JSON.parse(readFileSync(backupFile, "utf8"));
  envelope.data = (envelope.data[0] === "A" ? "B" : "A") + envelope.data.slice(1);
  const tamperedFile = path.join(backupDir, "tampered.backup.json");
  writeFileSync(tamperedFile, JSON.stringify(envelope), { mode: 0o600 });

  const tampered = execute(restoreScript, [tamperedFile], env);
  assert.notEqual(tampered.status, 0, "tampered ciphertext must fail authentication");
  assert.match(tampered.stderr, /Backup authentication failed/);
  assertCurrentState();

  const validRestore = execute(restoreScript, [backupFile], env);
  assert.equal(validRestore.status, 0, validRestore.stderr);
  const restoredDb = new DatabaseSync(dbPath, { readOnly: true });
  try {
    assert.equal(restoredDb.prepare("SELECT value FROM restore_guard WHERE id = 'guard'").get().value, "before-backup");
    assert.equal(restoredDb.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  } finally {
    restoredDb.close();
  }
  assert.deepEqual(JSON.parse(readFileSync(documentPath, "utf8")), { marker: "before-backup" });
});
