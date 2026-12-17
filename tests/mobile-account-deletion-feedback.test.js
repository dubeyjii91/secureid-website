import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const api = await readFile(new URL("../mobile/src/api.ts", import.meta.url), "utf8");
const security = await readFile(new URL("../mobile/app/security.tsx", import.meta.url), "utf8");

test("native account deletion preserves structured server errors for actionable feedback", () => {
  assert.match(api, /error\.payload\s*=\s*payload/);
  assert.match(api, /error\.status\s*=\s*response\.status/);
});

test("native account deletion explains institution retention blockers instead of showing a generic failure", () => {
  assert.match(security, /error\?\.status === 409 && error\?\.payload\?\.code === "INSTITUTION_RECORDS_REQUIRE_RETENTION"/);
  assert.match(security, /error\?\.payload\?\.blockers/);
  assert.match(security, /item\.label/);
  assert.match(security, /item\.count/);
  assert.match(security, /Records that need to be transferred or retained/);
  assert.match(security, /Account linked to institution records/);
});
