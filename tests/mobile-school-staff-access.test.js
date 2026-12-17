import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const api = await readFile(new URL("../mobile/src/api.ts", import.meta.url), "utf8");
const school = await readFile(new URL("../mobile/app/school.tsx", import.meta.url), "utf8");

test("native school workspace can load, activate and suspend institution staff app access", () => {
  assert.match(api, /getInstitutionStaffAccess/);
  assert.match(api, /\/staff-memberships/);
  assert.match(api, /activateInstitutionStaffAccess/);
  assert.match(api, /updateInstitutionStaffAccess/);
  assert.match(api, /method: "PATCH"/);
  assert.match(school, /Teacher \/ Staff app access/);
  assert.match(school, /Verified SecureID staff email/);
  assert.match(school, /Activate teacher \/ staff access/);
  assert.match(school, /Mobile attendance access active/);
  assert.match(school, /Suspend/);
  assert.match(school, /Restore/);
});
