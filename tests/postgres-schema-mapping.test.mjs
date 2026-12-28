import test from "node:test";
import assert from "node:assert/strict";
import { suggestPostgresType } from "../scripts/postgres-schema-mapping.mjs";

test("maps common SQLite affinities to conservative PostgreSQL type suggestions", () => {
  assert.equal(suggestPostgresType("INTEGER").postgresType, "BIGINT");
  assert.equal(suggestPostgresType("TEXT").postgresType, "TEXT");
  assert.equal(suggestPostgresType("BLOB").postgresType, "BYTEA");
  assert.equal(suggestPostgresType("REAL").postgresType, "DOUBLE PRECISION");
  assert.equal(suggestPostgresType("NUMERIC").postgresType, "NUMERIC");
});

test("marks ambiguous declarations for manual review", () => {
  assert.equal(suggestPostgresType("BOOLEAN").confidence, "review-required");
  assert.equal(suggestPostgresType("TIMESTAMP").confidence, "review-required");
  assert.equal(suggestPostgresType("").postgresType, "BYTEA");
  assert.equal(suggestPostgresType("CUSTOM_VALUE").confidence, "review-required");
});
