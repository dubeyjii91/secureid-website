import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeDatabaseSource,
  summarizeDatabaseFindings,
} from "../scripts/database-callsite-analyzer.mjs";

test("finds synchronous database APIs and reports one-based source lines", () => {
  const source = [
    'import { DatabaseSync } from "node:sqlite";',
    "const rows = database.prepare('SELECT 1').all();",
    "database.exec('PRAGMA foreign_keys = ON');",
  ].join("\n");

  const findings = analyzeDatabaseSource(source);
  assert.deepEqual(
    Object.fromEntries(findings.map(({ category, count }) => [category, count])),
    {
      "sync-prepare": 1,
      "sync-exec": 1,
      "sqlite-schema-introspection": 1,
      "database-sync-import": 1,
    },
  );
  assert.deepEqual(findings.find(({ category }) => category === "sync-prepare").lines, [2]);
  assert.deepEqual(findings.find(({ category }) => category === "sync-exec").lines, [3]);
});

test("detects SQLite-only SQL constructs without matching ordinary SQL", () => {
  const findings = analyzeDatabaseSource([
    "INSERT OR REPLACE INTO users(id) VALUES (?)",
    "INSERT OR IGNORE INTO sessions(token) VALUES (?)",
    "SELECT strftime('%s', 'now'), datetime('now'), last_insert_rowid()",
    "SELECT * FROM users WHERE id = ?",
  ].join("\n"));

  assert.equal(findings.find(({ category }) => category === "sqlite-insert-replace").count, 2);
  assert.equal(findings.find(({ category }) => category === "sqlite-specific-function").count, 3);
  assert.equal(findings.some(({ category }) => category === "sync-prepare"), false);
});

test("returns no findings for source without database-specific indicators", () => {
  assert.deepEqual(analyzeDatabaseSource("export const answer = 42;\n"), []);
});

test("summarizes categories across files, including zero-count categories", () => {
  const summary = summarizeDatabaseFindings([
    { file: "server/a.js", findings: [{ category: "sync-prepare", count: 2, lines: [1, 4] }] },
    { file: "server/b.js", findings: [{ category: "sync-prepare", count: 1, lines: [8] }, { category: "sync-exec", count: 1, lines: [3] }] },
  ]);

  assert.equal(summary.filesWithFindings, 2);
  assert.equal(summary.totals["sync-prepare"], 3);
  assert.equal(summary.totals["sync-exec"], 1);
  assert.equal(summary.totals["database-sync-import"], 0);
});

test("formats aggregate totals from the report without requiring a database", async () => {
  const { formatDatabaseInventoryReport } = await import("../scripts/database-callsite-analyzer.mjs");
  const output = formatDatabaseInventoryReport({
    filesScanned: 3,
    filesWithFindings: 1,
    totals: { "sync-prepare": 2, "sync-exec": 0 },
    files: [{ file: "server/example.js", findings: [{ category: "sync-prepare", count: 2, lines: [4, 9] }] }],
    scope: "server/**/*.js",
    safety: "Read-only source inspection.",
  });
  assert.match(output, /sync-prepare: 2/);
  assert.match(output, /sync-exec: 0/);
  assert.equal(output.includes("server/example.js"), true);
});
