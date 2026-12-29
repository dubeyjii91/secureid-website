import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("hostel visitor register is tenant-scoped and only logs currently checked-in residents", async () => {
  const server = await read("server/production-features.js");
  assert.match(server, /CREATE TABLE IF NOT EXISTS hostel_visitors/);
  assert.match(server, /hostel-visitors/);
  assert.match(server, /getHostelMembership\(req,institutionId,\["institution_admin","warden"\]\)/);
  assert.match(server, /a\.checked_in_at IS NOT NULL AND a\.checked_out_at IS NULL/);
  assert.match(server, /visitor_checked_in/);
  assert.match(server, /visitor_checked_out/);
  assert.match(server, /checked_out_at IS NULL/);
});

test("hostel maintenance tickets belong to the resident's active bed and have audited warden transitions", async () => {
  const server = await read("server/production-features.js");
  assert.match(server, /CREATE TABLE IF NOT EXISTS hostel_maintenance_requests/);
  assert.match(server, /getHostelMembership\(req,institutionId,\["student"\]\)/);
  assert.match(server, /h\.student_user_id=\? AND a\.status='allocated'/);
  assert.match(server, /maintenance_requested/);
  assert.match(server, /maintenance_status_changed/);
  assert.match(server, /\["acknowledged","in_progress","resolved","rejected"\]/);
  assert.match(server, /A closed maintenance request cannot be changed/);
});

test("hostel services are available in the website and native student app", async () => {
  const [web, component, mobile, api] = await Promise.all([
    read("src/HostelManagement.jsx"), read("src/HostelServices.jsx"),
    read("mobile/app/hostel.tsx"), read("mobile/src/api.ts")
  ]);
  assert.match(web, /HostelServices/);
  assert.match(component, /Visitor check-in register/);
  assert.match(component, /Maintenance queue/);
  assert.match(component, /Report a hostel maintenance issue/);
  assert.match(mobile, /Report a maintenance issue/);
  assert.match(api, /getHostelMaintenance/);
  assert.match(api, /submitHostelMaintenance/);
});
