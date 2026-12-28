import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createInstitutionAccessRepository } from "../server/repositories/institution-access-repository.js";

function fixture() {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE institution_memberships (id TEXT PRIMARY KEY, institution_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, status TEXT NOT NULL);
    CREATE TABLE institution_membership_role_grants (membership_id TEXT NOT NULL, role TEXT NOT NULL);
    CREATE TABLE institution_staff_access (membership_id TEXT PRIMARY KEY);
  `);
  return { database, repository: createInstitutionAccessRepository(database) };
}

test("returns only the membership for the requested user and institution", async () => {
  const { database, repository } = fixture();
  database.exec(`
    INSERT INTO institution_memberships VALUES ('m1','college-a','user-a','student','active'),('m2','college-b','user-a','institution_admin','active'),('m3','college-a','user-b','reviewer','suspended');
  `);
  assert.equal((await repository.getMembership("user-a", "college-a")).id, "m1");
  assert.equal((await repository.getMembership("user-a", "college-b")).id, "m2");
  assert.equal((await repository.getMembership("user-b", "college-a")).status, "suspended");
  assert.equal(await repository.getMembership("user-a", "college-c"), undefined);
  database.close();
});

test("preserves effective warden and staff roles while retaining the base role", async () => {
  const { database, repository } = fixture();
  database.exec(`
    INSERT INTO institution_memberships VALUES ('warden','college-a','user-a','reviewer','active'),('staff','college-a','user-b','student','active'),('admin','college-a','user-c','institution_admin','active');
    INSERT INTO institution_membership_role_grants VALUES ('warden','warden');
    INSERT INTO institution_staff_access VALUES ('staff');
  `);
  const warden = await repository.getMembership("user-a", "college-a");
  assert.equal(warden.role, "warden");
  assert.equal(warden.baseRole, "reviewer");
  assert.equal(Number(warden.hasWardenRole), 1);
  const staff = await repository.getMembership("user-b", "college-a");
  assert.equal(staff.role, "staff");
  assert.equal(staff.baseRole, "student");
  assert.equal((await repository.getMembership("user-c", "college-a")).role, "institution_admin");
  database.close();
});

test("requires a synchronous SQLite-compatible database", () => {
  assert.throws(() => createInstitutionAccessRepository(null), /synchronous SQLite-compatible database/);
});
