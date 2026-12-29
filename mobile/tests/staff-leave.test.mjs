import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
const screen = await readFile(new URL("../app/staff-leave.tsx", import.meta.url), "utf8");
const dashboard = await readFile(new URL("../app/index.tsx", import.meta.url), "utf8");

test("native staff leave uses the authenticated institution-scoped HR endpoints", () => {
  assert.match(api, /getInstitutionStaffLeave/);
  assert.match(api, /requestInstitutionStaffLeave/);
  assert.match(api, /\/hr\/leave/);
  assert.match(screen, /listInstitutionMemberships/);
  assert.match(screen, /role === "reviewer"/);
  assert.match(screen, /Submit leave request/);
  assert.match(screen, /My requests/);
  assert.match(screen, /reviewNote/);
});

test("only staff reviewer memberships get the mobile leave entry point", () => {
  assert.match(dashboard, /institutionMembership\.role === "reviewer"/);
  assert.match(dashboard, /router\.push\("\/staff-leave"\)/);
});
