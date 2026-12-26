import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { buildSqlitePostgresPreflight } from "../scripts/sqlite-postgres-preflight.mjs";

function withDatabase(run) {
  const directory = mkdtempSync(path.join(tmpdir(), "secureid-preflight-"));
  const databasePath = path.join(directory, "fixture.sqlite");
  const database = new DatabaseSync(databasePath);
  try {
    run(database, databasePath);
  } finally {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

test("preflight reports schema, row counts, indexes and parent-first insertion order", () => {
  withDatabase((database, databasePath) => {
    database.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE parents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT COLLATE NOCASE NOT NULL UNIQUE
      );
      CREATE TABLE children (
        id INTEGER PRIMARY KEY,
        parent_id INTEGER NOT NULL REFERENCES parents(id) ON DELETE CASCADE,
        label TEXT NOT NULL
      );
      CREATE INDEX children_label_idx ON children(label);
      INSERT INTO parents(email) VALUES ('owner@example.test');
      INSERT INTO children(id, parent_id, label) VALUES (1, 1, 'student');
    `);

    const report = buildSqlitePostgresPreflight(databasePath);

    assert.equal(report.reportVersion, 1);
    assert.equal(report.source.engine, "sqlite");
    assert.equal(report.integrity.ok, true);
    assert.equal(report.integrity.foreignKeyViolationCount, 0);
    assert.equal(report.summary.tableCount, 2);
    assert.equal(report.summary.rowCount, 2);
    assert.ok(report.summary.indexCount >= 2);
    assert.deepEqual(report.insertionOrder, ["parents", "children"]);

    const parent = report.tables.find((table) => table.name === "parents");
    const child = report.tables.find((table) => table.name === "children");
    assert.equal(parent.rowCount, 1);
    assert.ok(parent.sqliteFeatures.includes("AUTOINCREMENT"));
    assert.ok(parent.sqliteFeatures.includes("NOCASE collation"));
    assert.equal(child.foreignKeys[0].table, "parents");
    assert.ok(child.indexes.some((index) => index.name === "children_label_idx"));
    assert.ok(report.warnings.some((warning) => warning.includes("AUTOINCREMENT")));
  });
});

test("preflight identifies foreign-key violations without exporting row values", () => {
  withDatabase((database, databasePath) => {
    database.exec(`
      CREATE TABLE parents (id INTEGER PRIMARY KEY);
      CREATE TABLE children (
        id INTEGER PRIMARY KEY,
        parent_id INTEGER REFERENCES parents(id)
      );
      PRAGMA foreign_keys = OFF;
      INSERT INTO children(id, parent_id) VALUES (7, 999);
    `);

    const report = buildSqlitePostgresPreflight(databasePath);

    assert.equal(report.integrity.ok, true);
    assert.equal(report.integrity.foreignKeyViolationCount, 1);
    assert.equal(report.integrity.foreignKeyViolations[0].table, "children");
    assert.ok(report.warnings.some((warning) => warning.includes("foreign_key_check")));
    assert.equal(JSON.stringify(report).includes("999"), false);
  });
});

test("preflight reports cyclic foreign-key dependencies", () => {
  withDatabase((database, databasePath) => {
    database.exec(`
      CREATE TABLE alpha (id INTEGER PRIMARY KEY, beta_id INTEGER REFERENCES beta(id));
      CREATE TABLE beta (id INTEGER PRIMARY KEY, alpha_id INTEGER REFERENCES alpha(id));
    `);

    const report = buildSqlitePostgresPreflight(databasePath);

    assert.deepEqual(report.summary.cyclicForeignKeyTables, ["alpha", "beta"]);
    assert.equal(report.insertionOrder.length, 0);
    assert.ok(report.warnings.some((warning) => warning.includes("cyclic foreign-key")));
  });
});

test("preflight leaves source rows unchanged", () => {
  withDatabase((database, databasePath) => {
    database.exec("CREATE TABLE records (id INTEGER PRIMARY KEY); INSERT INTO records VALUES (1)");

    const report = buildSqlitePostgresPreflight(databasePath);

    assert.equal(report.summary.rowCount, 1);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM records").get().count, 1);
    assert.equal(database.prepare("SELECT id FROM records").get().id, 1);
  });
});

test("preflight rejects a missing database path", () => {
  assert.throws(
    () => buildSqlitePostgresPreflight(path.join(tmpdir(), "secureid-preflight-does-not-exist.sqlite")),
    /does not exist/,
  );
});
