import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { registerBackupTrigger } from "../server/backup-trigger.js";

const token = "r".repeat(43);
const restoreSummary = {
  success: true,
  databaseIntegrity: "ok",
  tableCount: 112,
  sourceDatabaseDocumentRecordCount: 0,
  sourceDocumentCount: 0,
  restoredDatabaseDocumentRecordCount: 0,
  restoredDocumentCount: 0,
  documentStorageReconciled: true,
  recordToBlobMappingVerified: true,
  documentRestoreVerified: false,
  isolated: true
};

async function startServer(t, options = {}) {
  const app = express();
  registerBackupTrigger({
    app,
    runBackup: () => ({ success: true, file: "/tmp/unused.backup.json", sha256: "a".repeat(64) }),
    getBackupFile: async () => null,
    runRestoreDrill: options.runRestoreDrill || (() => restoreSummary),
    env: { BACKUP_TRIGGER_TOKEN: token }
  });
  const server = app.listen(0);
  await once(server, "listening");
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  return `http://127.0.0.1:${server.address().port}/api/internal/backup/restore-drill`;
}

test("off-site restore verification authenticates and returns only isolated integrity metadata", async (t) => {
  let receivedBytes = null;
  const url = await startServer(t, {
    runRestoreDrill: (file) => {
      assert.match(file, /secureid-offsite-restore/);
      receivedBytes = readFileSync(file);
      return restoreSummary;
    }
  });
  const body = Buffer.from('{"version":2,"data":"synthetic-ciphertext"}');
  const denied = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body
  });
  assert.equal(denied.status, 401);
  await denied.arrayBuffer();
  assert.equal(receivedBytes, null);

  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
    body
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store, private");
  const payload = await response.json();
  assert.deepEqual(receivedBytes, body);
  assert.deepEqual(payload, {
    success: true,
    databaseIntegrity: "ok",
    tableCount: 112,
    sourceDatabaseDocumentRecordCount: 0,
    sourceDocumentCount: 0,
    restoredDatabaseDocumentRecordCount: 0,
    restoredDocumentCount: 0,
    documentStorageReconciled: true,
    recordToBlobMappingVerified: true,
    documentRestoreVerified: false,
    isolated: true
  });
  assert.equal(JSON.stringify(payload).includes("/tmp/"), false);
});

test("off-site restore verification hides restore failures and never exposes filesystem details", async (t) => {
  const url = await startServer(t, {
    runRestoreDrill: () => { throw new Error("private path /data/private/student-records"); }
  });
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
    body: Buffer.from("synthetic-encrypted-artifact")
  });
  assert.equal(response.status, 500);
  const payload = await response.json();
  assert.deepEqual(payload, { success: false, message: "Off-site backup restore verification failed." });
  assert.equal(JSON.stringify(payload).includes("/data/private"), false);
});

test("off-site restore verification rejects empty or untyped uploads", async (t) => {
  const url = await startServer(t);
  const empty = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
    body: Buffer.alloc(0)
  });
  assert.equal(empty.status, 400);
  await empty.arrayBuffer();

  const untyped = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ backup: "not-raw-bytes" })
  });
  assert.equal(untyped.status, 415);
  await untyped.arrayBuffer();
});
