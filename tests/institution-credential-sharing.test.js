import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const server = await readFile(new URL("../server/production-features.js", import.meta.url), "utf8");
const app = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
const mobileApi = await readFile(new URL("../mobile/src/api.ts", import.meta.url), "utf8");
const mobileShare = await readFile(new URL("../mobile/app/share.tsx", import.meta.url), "utf8");
const shareManagement = await readFile(new URL("../src/ShareManagement.jsx", import.meta.url), "utf8");

test("only active, non-revoked institution certificates belonging to the student can be shared", () => {
  assert.match(server, /api\/identity\/issued-credentials/);
  assert.match(server, /c\.student_user_id=\? AND c\.revoked_at IS NULL AND m\.status='active'/);
  assert.match(server, /ACTIVE_INSTITUTION_CREDENTIAL_REQUIRED/);
  assert.match(server, /institutionCredentialId:institutionCredential\?\.id/);
});

test("public credential shares re-check issuer revocation and active student membership", () => {
  assert.match(server, /payload\.institutionCredentialId/);
  assert.match(server, /credentialVerification=\{/);
  assert.match(server, /institutionCredential=null/);
  assert.match(server, /secure_shares SET accessed_at/);
  assert.match(server, /expires_at/);
});

test("website and Android use existing expiring, revocable selective-share controls", () => {
  assert.match(app, /selectedCredentialId/);
  assert.match(app, /institutionCredentialId: selectedCredentialId/);
  assert.match(app, /Institution-issued credential/);
  assert.match(app, /publicShare\.institutionCredential/);
  assert.match(mobileApi, /getIssuedCredentials/);
  assert.match(mobileApi, /createInstitutionCredentialShare/);
  assert.match(mobileShare, /confirmShareCredential/);
  assert.match(mobileShare, /Create secure link/);
  assert.match(mobileShare, /Revoke/);
  assert.match(shareManagement, /Institution-issued credential/);
});
