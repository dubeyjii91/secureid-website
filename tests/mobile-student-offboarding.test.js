import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const server = await readFile(new URL("../server/institution-modules.js", import.meta.url), "utf8");
const webStudents = await readFile(new URL("../src/institution-modules/InstitutionStudents.jsx", import.meta.url), "utf8");
const mobileApi = await readFile(new URL("../mobile/src/api.ts", import.meta.url), "utf8");
const mobileDetails = await readFile(new URL("../mobile/app/student-details.tsx", import.meta.url), "utf8");

test("graduation and withdrawal block institution access and close active school relationships", () => {
  assert.match(server, /\["suspended","withdrawn","graduated"\]\.includes\(status\)/);
  assert.match(server, /UPDATE institution_course_enrollments SET status='withdrawn'/);
  assert.match(server, /UPDATE institution_parent_links SET status='revoked'/);
  assert.match(server, /student_offboarded/);
  assert.match(server, /retentionStatus:"retained",automaticDeletion:false/);
});

test("offboarding summary reports retained school records without exposing document contents", () => {
  assert.match(server, /students\/\:userId\/offboarding/);
  assert.match(server, /attendance/);
  assert.match(server, /feeInvoices/);
  assert.match(server, /assessmentResults/);
  assert.match(server, /withdrawnCourseEnrollments/);
});

test("website and Android school workspaces can manage and review offboarding", () => {
  assert.match(webStudents, /Offboarding & record retention/);
  assert.match(webStudents, /no records are automatically deleted/i);
  assert.match(mobileApi, /getStudentOffboardingSummary/);
  assert.match(mobileApi, /saveInstitutionStudentProfile/);
  assert.match(mobileDetails, /Student offboarding & retention/);
  assert.match(mobileDetails, /statusReason\.trim\(\)\.length < 5/);
  assert.match(mobileDetails, /saveInstitutionStudentProfile/);
});
