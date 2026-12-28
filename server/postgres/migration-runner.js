import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_MIGRATIONS_DIRECTORY = fileURLToPath(new URL("../migrations/postgresql/", import.meta.url));
const MIGRATION_LOCK_KEY = "secureid:postgresql:migrations:v1";
const MIGRATION_TABLE = "secureid_schema_migrations";

function checksum(sql) {
  return createHash("sha256").update(sql).digest("hex");
}

function migrationVersion(filename) {
  const match = /^(\\d{4})_([a-z0-9][a-z0-9_-]*)\\.sql$/.exec(filename);
  if (!match) throw new Error(`Invalid PostgreSQL migration filename: ${filename}`);
  return match[1];
}

/**
 * Apply ordered SQL migrations using one PostgreSQL session-level advisory lock.
 * Each migration is atomic and recorded with a SHA-256 checksum. This runner
 * never creates prerequisite application tables or copies data from SQLite.
 */
export async function applyPostgresMigrations(pool, { directory = DEFAULT_MIGRATIONS_DIRECTORY } = {}) {
  if (!pool || typeof pool.connect !== "function") {
    throw new TypeError("A PostgreSQL pool with connect() is required.");
  }

  const filenames = (await readdir(directory))
    .filter((filename) => filename.endsWith(".sql"))
    .sort();
  const migrations = [];
  const seenVersions = new Set();

  for (const filename of filenames) {
    const version = migrationVersion(filename);
    if (seenVersions.has(version)) throw new Error(`Duplicate PostgreSQL migration version: ${version}`);
    seenVersions.add(version);
    const sql = await readFile(path.join(directory, filename), "utf8");
    if (!sql.trim()) throw new Error(`PostgreSQL migration is empty: ${filename}`);
    migrations.push({ version, filename, sql, checksum: checksum(sql) });
  }

  const client = await pool.connect();
  let lockAcquired = false;
  const applied = [];
  try {
    await client.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [MIGRATION_LOCK_KEY]);
    lockAcquired = true;
    await client.query(`
      CREATE TABLE IF NOT EXISTS ${MIGRATION_TABLE} (
        version TEXT PRIMARY KEY,
        filename TEXT NOT NULL,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    for (const migration of migrations) {
      const existing = await client.query(
        "SELECT filename, checksum FROM secureid_schema_migrations WHERE version = $1",
        [migration.version],
      );
      if (existing.rows.length) {
        const recorded = existing.rows[0];
        if (recorded.checksum !== migration.checksum || recorded.filename !== migration.filename) {
          throw new Error(
            `Applied PostgreSQL migration ${migration.version} was modified. Restore the original file or create a new migration.`,
          );
        }
        continue;
      }

      await client.query("BEGIN");
      try {
        await client.query(migration.sql);
        await client.query(
          "INSERT INTO secureid_schema_migrations(version, filename, checksum) VALUES ($1, $2, $3)",
          [migration.version, migration.filename, migration.checksum],
        );
        await client.query("COMMIT");
        applied.push(migration.version);
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch {}
        throw new Error(`PostgreSQL migration ${migration.filename} failed: ${error.message}`, { cause: error });
      }
    }

    return { applied, alreadyCurrent: migrations.length - applied.length, total: migrations.length };
  } finally {
    if (lockAcquired) {
      try {
        await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [MIGRATION_LOCK_KEY]);
      } finally {
        client.release();
      }
    } else {
      client.release();
    }
  }
}
