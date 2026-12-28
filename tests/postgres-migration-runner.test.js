import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { applyPostgresMigrations } from "../server/postgres/migration-runner.js";

async function fixture(t, files) {
  const directory = await mkdtemp(path.join(tmpdir(), "secureid-pg-migrations-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const [name, sql] of Object.entries(files)) await writeFile(path.join(directory, name), sql);
  return directory;
}

function poolFixture({ failSql = null } = {}) {
  const calls = [];
  const applied = new Map();
  const client = {
    async query(sql, values = []) {
      const normalized = sql.trim().replace(/\\s+/g, " ");
      calls.push({ sql: normalized, values });
      if (failSql && normalized.includes(failSql)) throw new Error("simulated SQL failure");
      if (normalized.startsWith("SELECT filename, checksum")) {
        const row = applied.get(values[0]);
        return { rows: row ? [row] : [] };
      }
      if (normalized.startsWith("INSERT INTO secureid_schema_migrations")) {
        applied.set(values[0], { filename: values[1], checksum: values[2] });
      }
      return { rows: [], rowCount: 1 };
    },
    release() { calls.push({ sql: "RELEASE", values: [] }); },
  };
  return { calls, applied, async connect() { return client; } };
}

test("PostgreSQL migrations apply in filename order and become idempotent", async (t) => {
  const directory = await fixture(t, {
    "0002_sessions.sql": "CREATE TABLE sessions (id TEXT);",
    "0001_core.sql": "CREATE TABLE users (id TEXT);",
    "README.md": "ignored",
  });
  const pool = poolFixture();
  assert.deepEqual(await applyPostgresMigrations(pool, { directory }), {
    applied: ["0001", "0002"], alreadyCurrent: 0, total: 2,
  });
  assert.deepEqual(await applyPostgresMigrations(pool, { directory }), {
    applied: [], alreadyCurrent: 2, total: 2,
  });
  assert.deepEqual([...pool.applied.keys()], ["0001", "0002"]);
  assert.equal(pool.calls.filter((call) => call.sql === "BEGIN").length, 2);
  assert.equal(pool.calls.filter((call) => call.sql === "COMMIT").length, 2);
  assert.equal(pool.calls.filter((call) => call.sql.startsWith("SELECT pg_advisory_unlock")).length, 2);
});

test("a failed migration rolls back and does not record its version", async (t) => {
  const directory = await fixture(t, { "0001_core.sql": "CREATE TABLE broken (id TEXT);" });
  const pool = poolFixture({ failSql: "CREATE TABLE broken" });
  await assert.rejects(applyPostgresMigrations(pool, { directory }), /0001_core.sql failed/);
  assert.equal(pool.applied.has("0001"), false);
  assert.equal(pool.calls.some((call) => call.sql === "ROLLBACK"), true);
  assert.equal(pool.calls.at(-2).sql.startsWith("SELECT pg_advisory_unlock"), true);
  assert.equal(pool.calls.at(-1).sql, "RELEASE");
});

test("an applied migration cannot silently change", async (t) => {
  const directory = await fixture(t, { "0001_core.sql": "CREATE TABLE users (id TEXT);" });
  const pool = poolFixture();
  await applyPostgresMigrations(pool, { directory });
  await writeFile(path.join(directory, "0001_core.sql"), "CREATE TABLE users (id TEXT, email TEXT);");
  await assert.rejects(applyPostgresMigrations(pool, { directory }), /was modified/);
  assert.equal(pool.calls.at(-1).sql, "RELEASE");
});

test("invalid and duplicate migration versions are rejected before connecting", async (t) => {
  const invalid = await fixture(t, { "notes.sql": "SELECT 1;" });
  let connects = 0;
  const pool = { async connect() { connects += 1; return { query: async () => ({ rows: [] }), release() {} }; } };
  await assert.rejects(applyPostgresMigrations(pool, { directory: invalid }), /Invalid PostgreSQL migration filename/);
  const duplicate = await fixture(t, {
    "0001_core.sql": "SELECT 1;",
    "0001_duplicate.sql": "SELECT 2;",
  });
  await assert.rejects(applyPostgresMigrations(pool, { directory: duplicate }), /Duplicate PostgreSQL migration version/);
  assert.equal(connects, 0);
});

test("migration runner requires a PostgreSQL pool", async () => {
  await assert.rejects(applyPostgresMigrations(null), /PostgreSQL pool/);
});
