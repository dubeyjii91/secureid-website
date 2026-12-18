import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const api = await readFile(new URL("../mobile/src/api.ts", import.meta.url), "utf8");
const screen = await readFile(new URL("../mobile/app/certificates.tsx", import.meta.url), "utf8");
const dashboard = await readFile(new URL("../mobile/app/index.tsx", import.meta.url), "utf8");

test("mobile certificates workspace supports student requests and institution review", () => {
  assert.match(api, /getInstitutionCertificates/);
  assert.match(api, /requestInstitutionCertificate/);
  assert.match(api, /reviewInstitutionCertificate/);
  assert.match(api, /issueInstitutionCertificate/);
  assert.match(screen, /Request a certificate/);
  assert.match(screen, /My certificate requests/);
  assert.match(screen, /Certificate request queue/);
  assert.match(screen, /Issue certificate/);
  assert.match(screen, /verificationPath/);
  assert.match(screen, /institution_admin/);
  assert.match(screen, /reviewer/);
  assert.match(screen, /student/);
});

test("mobile dashboard links to the certificate workspace", () => {
  assert.match(dashboard, /title="Certificates"/);
  assert.match(dashboard, /router\.push\("\/certificates"\)/);
});
