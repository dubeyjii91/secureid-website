import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const production = await readFile(new URL("../server/production-features.js", import.meta.url), "utf8");
const website = await readFile(new URL("../src/CollegeWorkspace.jsx", import.meta.url), "utf8");
const mobileApi = await readFile(new URL("../mobile/src/api.ts", import.meta.url), "utf8");
const mobileSchool = await readFile(new URL("../mobile/app/school.tsx", import.meta.url), "utf8");
const mobileInvite = await readFile(new URL("../mobile/app/staff-invitation.tsx", import.meta.url), "utf8");
const appShell = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
const mobileHome = await readFile(new URL("../mobile/app/index.tsx", import.meta.url), "utf8");

test("staff invitations are MFA-protected, institution-admin-only, expiring and stored as token hashes", () => {
  assert.match(production, /app\.post\("\/api\/institutions\/:institutionId\/staff-invitations", enforceSameOrigin, requireAuth, requireMfaProduction/);
  assert.match(production, /hasInstitutionRole\(actor,"institution_admin"\)/);
  assert.match(production, /crypto\.randomBytes\(32\)/);
  assert.match(production, /crypto\.createHash\("sha256"\)/);
  assert.match(production, /7\*24\*60\*60\*1000/);
  assert.match(production, /token_hash TEXT NOT NULL UNIQUE/);
  assert.match(production, /idx_staff_invitations_one_pending/);
  assert.match(production, /const validEmail=/);
  assert.match(production, /STAFF_EMAIL_NOT_VERIFIED/);
});

test("invitation acceptance binds the one-time token to the verified signed-in email and prevents owner access", () => {
  assert.match(production, /app\.post\("\/api\/institutions\/staff-invitations\/accept", enforceSameOrigin, requireAuth, requireMfaProduction/);
  assert.match(production, /lower\(email\)=\? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>\?/);
  assert.match(production, /PLATFORM_OWNER_ISOLATED/);
  assert.match(production, /staff_invitation_accepted/);
  assert.match(production, /UPDATE institution_staff_invitations SET accepted_at=\?/);
  assert.match(production, /freshInvite=database\.prepare/);
  assert.match(production, /if\(!consumed\.changes\)/);
  assert.match(production, /app\.delete\("\/api\/institutions\/:institutionId\/staff-invitations\/:invitationId"/);
});

test("website and native school workspace can create staff invitations and present the acceptance link", () => {
  assert.match(website, /createStaffInvitation/);
  assert.match(website, /acceptStaffInvitation/);
  assert.match(website, /staff-invitations\/accept/);
  assert.match(mobileApi, /createInstitutionStaffInvitation/);
  assert.match(mobileApi, /acceptInstitutionStaffInvitation/);
  assert.match(mobileSchool, /createInstitutionStaffInvitation/);
  assert.match(mobileSchool, /Invite new staff member/);
  assert.match(mobileInvite, /acceptInstitutionStaffInvitation/);
  assert.match(mobileHome, /Accept staff invitation/);
  assert.match(appShell, /get\("page"\) === "college"/);
  assert.ok(production.includes('acceptancePath:"/?page=college&token="'));
});
