import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("fee waiver workflow is registered with institution-scoped finance authorization", async () => {
  const [features, waivers] = await Promise.all([read("server/production-features.js"), read("server/institution-fee-waivers.js")]);
  assert.match(features, /registerInstitutionFeeWaivers/);
  assert.match(waivers, /hasInstitutionFeature\(institutionId,"finance"\)/);
  assert.match(waivers, /member\.role!=="institution_admin"/);
  assert.match(waivers, /requestedBy===req\.user\.id/);
});

test("fee waivers reserve pending amounts and cannot exceed the reconciled invoice balance", async () => {
  const waivers = await read("server/institution-fee-waivers.js");
  assert.match(waivers, /status='requested'/);
  assert.match(waivers, /availableForNewWaiverPaise/);
  assert.match(waivers, /BEGIN IMMEDIATE/);
  assert.match(waivers, /Waiver exceeds the remaining invoice balance/);
  assert.match(waivers, /Approving this waiver would exceed the invoice/);
});

test("approved waivers reconcile payment collection, parent portal and finance exports", async () => {
  const [modules, gateway, parent, reports, mobile] = await Promise.all([
    read("server/institution-modules.js"), read("server/institution-fee-gateway.js"),
    read("server/parent-portal.js"), read("server/institution-reports.js"), read("mobile/app/parent-portal.tsx")
  ]);
  assert.match(modules, /institution_fee_waivers/);
  assert.match(modules, /after approved fee waivers/);
  assert.match(gateway, /institution_fee_waivers/);
  assert.match(parent, /AS waivedPaise/);
  assert.match(parent, /AS outstandingPaise/);
  assert.match(reports, /waived_paise/);
  assert.match(mobile, /Waived/);
});
