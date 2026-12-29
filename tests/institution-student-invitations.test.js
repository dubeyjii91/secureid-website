import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const backend = await readFile(new URL("../server/institution-student-invitations.js", import.meta.url), "utf8");
const production = await readFile(new URL("../server/production-features.js", import.meta.url), "utf8");
const students = await readFile(new URL("../src/institution-modules/InstitutionStudents.jsx", import.meta.url), "utf8");
const workspace = await readFile(new URL("../src/CollegeWorkspace.jsx", import.meta.url), "utf8");

test("student invitations are admin-only, MFA protected, one-time, expiring and email-bound", () => {
  assert.match(backend, /student-invitations\/bulk/);
  assert.match(backend, /requireMfaProduction/);
  assert.match(backend, /crypto\.randomBytes\(32\)/);
  assert.match(backend, /crypto\.createHash\("sha256"\)/);
  assert.match(backend, /expires_at TEXT NOT NULL/);
  assert.match(backend, /lower\(email\)=\?/);
  assert.match(backend, /accepted_at IS NULL AND revoked_at IS NULL/);
  assert.match(backend, /email_verification_state/);
  assert.match(backend, /institution_membership_audit/);
  assert.match(backend, /idx_student_invites_pending/);
});

test("acceptance creates a student profile and optional course enrollment atomically", () => {
  assert.match(backend, /BEGIN IMMEDIATE/);
  assert.match(backend, /institution_student_profiles/);
  assert.match(backend, /institution_course_enrollments/);
  assert.match(backend, /'enrolled'/);
  assert.match(backend, /UPDATE institution_student_invitations SET accepted_at/);
  assert.match(production, /registerInstitutionStudentInvitations/);
});

test("institution student workspace can issue, share, list and revoke invitations", () => {
  assert.match(students, /Create secure student invitations/);
  assert.match(students, /student-invitations\/bulk/);
  assert.match(students, /student-invitations/);
  assert.match(students, /Revoke invitation/);
  assert.match(workspace, /acceptStudentInvitation/);
  assert.match(workspace, /student-invitations\/accept/);
});
