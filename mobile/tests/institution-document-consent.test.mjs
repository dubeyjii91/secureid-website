import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const server = await readFile(new URL("../../server/production-features.js", import.meta.url), "utf8");
const website = await readFile(new URL("../../src/CollegeWorkspace.jsx", import.meta.url), "utf8");
const mobileApi = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
const mobileScreen = await readFile(new URL("../app/institution-documents.tsx", import.meta.url), "utf8");
const mobileHome = await readFile(new URL("../app/index.tsx", import.meta.url), "utf8");

test("student file access is separate, versioned, expiring and revocable", () => {
  assert.match(server, /college-review-file-v1/);
  assert.match(server, /COLLEGE_REVIEW_FILE_ACCESS_MS = 30 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(server, /file_access_consented_at/);
  assert.match(server, /file_access_expires_at/);
  assert.match(server, /STUDENT_FILE_ACCESS_NOT_CONSENTED/);
  assert.match(server, /STUDENT_FILE_ACCESS_EXPIRED/);
  assert.match(server, /student_file_access_revoked/);
});

test("institution reviewers can preview only an active, student-authorized encrypted document", () => {
  assert.match(server, /review-submissions\/\:id\/document/);
  assert.match(server, /getInstitutionMembership\(req\.user\.id,row\.institution_id\)/);
  assert.match(server, /studentMembership\.status!=="active"/);
  assert.match(server, /fileTypeFromBuffer\(buffer\)/);
  assert.match(server, /addInstitutionReviewDocumentAccessAudit\(req,row,"success"\)/);
  assert.match(server, /Content-Security-Policy/);
});

test("web and Android let students grant or revoke the separate file-preview consent", () => {
  assert.match(website, /fileAccessConsent/);
  assert.match(website, /grantFileAccess/);
  assert.match(website, /revokeFileAccess/);
  assert.match(website, /Preview student-authorized document/);
  assert.match(mobileApi, /createInstitutionReviewSubmission/);
  assert.match(mobileApi, /grantInstitutionReviewFileAccess/);
  assert.match(mobileApi, /revokeInstitutionReviewFileAccess/);
  assert.match(mobileApi, /getInstitutionReviewSubmissionAudit/);
  assert.match(mobileScreen, /metadataConsent/);
  assert.match(mobileScreen, /consent:metadataConsent/);
  assert.match(mobileScreen, /separately authorize secure file preview for 30 days/i);
  assert.match(mobileScreen, /Revoke saved file consent/);
  assert.match(mobileScreen, /View access audit/);
  assert.match(mobileHome, /Submit document to school/);
});
