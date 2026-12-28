import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresInstitutionAccessRepository } from "../server/repositories/institution-access-repository.js";

function fixture(rows = []) {
  const calls = [];
  const pool = {
    calls,
    async query(sql, values = []) {
      calls.push({ sql, values });
      return { rows };
    },
  };
  return { pool, repository: createPostgresInstitutionAccessRepository(pool) };
}

test("PostgreSQL membership lookup is scoped to both user and institution", async () => {
  const expected = {
    id: "membership-1",
    institution_id: "college-a",
    baseRole: "student",
    status: "active",
    role: "student",
    hasWardenRole: false,
  };
  const { pool, repository } = fixture([expected]);
  assert.deepEqual(await repository.getMembership("user-a", "college-a"), expected);
  assert.deepEqual(pool.calls[0].values, ["user-a", "college-a"]);
  assert.match(pool.calls[0].sql, /m\.user_id = \$1 AND m\.institution_id = \$2/);
});

test("PostgreSQL membership lookup preserves effective warden and staff roles", async () => {
  const warden = {
    id: "membership-warden",
    institution_id: "college-a",
    baseRole: "reviewer",
    status: "active",
    role: "warden",
    hasWardenRole: true,
  };
  const staff = {
    id: "membership-staff",
    institution_id: "college-a",
    baseRole: "student",
    status: "active",
    role: "staff",
    hasWardenRole: false,
  };
  const first = fixture([warden]);
  assert.deepEqual(await first.repository.getMembership("user-a", "college-a"), warden);
  assert.match(first.pool.calls[0].sql, /m\.role <> 'institution_admin' THEN 'warden'/);
  assert.match(first.pool.calls[0].sql, /THEN 'staff'/);

  const second = fixture([staff]);
  assert.deepEqual(await second.repository.getMembership("user-b", "college-a"), staff);
});

test("PostgreSQL membership lookup returns undefined for missing scope or membership", async () => {
  const { pool, repository } = fixture([]);
  assert.equal(await repository.getMembership("", "college-a"), undefined);
  assert.equal(await repository.getMembership("user-a", ""), undefined);
  assert.equal(await repository.getMembership("user-a", "college-a"), undefined);
  assert.equal(pool.calls.length, 1);
});

test("PostgreSQL institution access repository requires a query-capable pool", () => {
  assert.throws(() => createPostgresInstitutionAccessRepository(null), /query\(\)/);
});
