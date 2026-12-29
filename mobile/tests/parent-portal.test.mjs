import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
const screen = await readFile(new URL("../app/parent-portal.tsx", import.meta.url), "utf8");
const dashboard = await readFile(new URL("../app/index.tsx", import.meta.url), "utf8");

test("native Parent Portal uses the existing authenticated and link-scoped parent APIs", () => {
  assert.match(api, /getParentPortalChildren/);
  assert.match(api, /getParentPortalChild/);
  assert.match(api, /\/api\/parent-portal\/children/);
  assert.match(screen, /getParentPortalChildren/);
  assert.match(screen, /getParentPortalChild/);
  assert.match(screen, /Fees & dues/);
  assert.match(screen, /Exam results/);
  assert.match(screen, /Homework & assignments/);
  assert.match(screen, /only active parent-child links/);
});

test("Parent Portal is reachable from the dashboard and hidden from platform owner accounts", () => {
  assert.match(dashboard, /Parent Portal/);
  assert.match(dashboard, /userRole !== "owner"/);
  assert.match(dashboard, /router\.push\("\/parent-portal"\)/);
});

test("native Parent Portal displays linked-child school notices", () => { assert.match(screen,/School notices & circulars/); assert.ok(screen.includes("data.notices")); assert.match(api,/notices: Array/); });
