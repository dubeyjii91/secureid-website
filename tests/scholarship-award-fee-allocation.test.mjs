import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { ensureInstitutionFeeWaiverSchema } from "../server/institution-fee-waiver-schema.js";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("approved institution scholarships can be allocated to tenant-owned invoices through independent fee-waiver approval", async () => {
  const [server, ui, waiverModule] = await Promise.all([
    read("server/production-features.js"), read("src/ScholarshipManagement.jsx"), read("server/institution-fee-waivers.js")
  ]);
  assert.match(server, /scholarship-applications\/\:id\/fee-waivers/);
  assert.match(server, /member\.role!=="institution_admin"/);
  assert.match(server, /application\.status!=="approved"/);
  assert.match(server, /application\.studentUserId/);
  assert.match(server, /remaining unallocated scholarship award/);
  assert.match(server, /fee_waiver_requested/);
  assert.match(ui, /Allocate to fee invoice/);
  assert.match(ui, /different institution administrator must approve it/);
  assert.match(waiverModule, /scholarshipApplicationId/);
});

test("existing fee-waiver ledgers are migrated additively for scholarship application links", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE users(id TEXT PRIMARY KEY);
    CREATE TABLE institutions(id TEXT PRIMARY KEY);
    CREATE TABLE institution_fee_invoices(id TEXT PRIMARY KEY);
    CREATE TABLE institution_fee_payments(id TEXT PRIMARY KEY);
    CREATE TABLE institution_fee_waivers(
      id TEXT PRIMARY KEY,institution_id TEXT,invoice_id TEXT,student_user_id TEXT,amount_paise INTEGER,
      category TEXT,reason TEXT,status TEXT,idempotency_key TEXT,requested_by TEXT,reviewed_by TEXT,
      review_note TEXT,requested_at TEXT,updated_at TEXT
    );
  `);
  ensureInstitutionFeeWaiverSchema(db);
  const columns = db.prepare("PRAGMA table_info(institution_fee_waivers)").all().map(column => column.name);
  assert.ok(columns.includes("scholarship_application_id"));
  assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_fee_waivers_scholarship'").get());
  db.close();
});
