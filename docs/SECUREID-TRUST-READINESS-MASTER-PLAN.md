# SecureID trust-readiness master plan

Last audited: 2026-12-31
Production application baseline commit: 65b6cba247673d0e55e7c983cd624cacde05fcf5
Current documentation baseline commit: abe23322f7e0eb1883abf8ad45890c746bd9097c
Status: implementation roadmap and evidence register; not a launch approval.

This document is deliberately evidence-led. A feature is not marked complete merely because a screen, API route, CI test, or successful deployment exists. Production claims require the relevant runtime, device, security, legal, or operational evidence.

## Five questions a college principal must be able to ask — and SecureID's evidence required

### 1. How do you protect student data?

**Implemented controls evidenced in the repository**
- Password hashing, session handling, email verification/MFA, recovery and security notifications are implemented.
- Document content is encrypted at rest with an operator-managed key.
- Share links have expiry/revocation controls and non-cacheable response protections.
- CI includes dependency audit, Trivy, CodeQL, build, lint, automated tests, and passive DAST.

**Evidence still required before making a strong assurance**
- Independent third-party penetration test with remediation and retest.
- Fresh production tests for account isolation, direct API authorization, session replay/logout, MFA bypass resistance, upload validation, CSRF, rate limiting, and share-token behavior.
- Confirm current production secret configuration, key custody/rotation and access boundaries without exposing secret values.
- A documented incident-response contact, escalation path, and breach-response procedure.

**Permitted statement today:** SecureID implements multiple security controls and automated checks. Do not claim that it is independently certified, penetration-tested, end-to-end encrypted, or immune to breaches.

### 2. What happens if hosting or storage fails?

**Implemented controls evidenced**
- Production currently uses one SecureID service replica and a persistent Railway volume mounted at /data.
- SQLite and encrypted document files are stored on that volume.
- AES-256-GCM encrypted backups include a database snapshot and encrypted document blobs.
- Restore validates the authenticated backup, checks SQLite integrity, stages restored documents, and retains a pre-restore database copy.
- The 2026-12-14 private vault workflow run #39 retrieved the actual encrypted off-site artifact, verified its manifest/hash, and restored it into isolated temporary database/document paths.
- The isolated restore verified SQLite integrity (`ok`), 126 tables, and document record-to-blob mapping checks. The source artifact contained zero active document records and zero document blobs.
- PR #261 separately added an isolated integration test that restores a synthetic AES-256-GCM document, decrypts it using the application's actual document decryption helper, and rejects tampered ciphertext.

**Blocking gaps**
- Recovery of a real user document remains unproven because the actual production artifact used for the off-site drill contained no active document records or document blobs.
- The connected Railway project currently has only its production environment. A non-production restore drill with an active synthetic encrypted document remains required; do not insert synthetic records into production to satisfy this.
- The private vault artifacts retain for 30 days; the separate app-repository workflow artifacts retain for 7 days. Both are temporary GitHub Actions artifacts subject to quota, expiry and workflow-run deletion; they are not permanent archival storage.
- Observed scheduled run creation times on 13–19 November were later than the configured 09:25 Asia/Kolkata schedule. The latest successful run does not establish that schedule punctuality is fixed.
- A Railway bucket exists, but the app's document storage path is not integrated with it. No durable archival/recovery service is currently evidenced.
- No formally agreed RPO/RTO or verified stale-backup alert is recorded.

**Required implementation sequence**
1. Keep single replica while SQLite and process-local rate limits remain.
2. Do not enable a paid bucket, cron service, database, or storage plan without explicit budget approval.
3. Keep the private GitHub Actions artifact as a temporary zero-budget off-platform copy, while treating its 30-day expiry/quota limits as residual risk.
4. Run an isolated non-production restore from an approved artifact containing an active synthetic encrypted document; verify the database/blob mapping and decrypt it with the application's actual document helper. Consider durable object storage only after cost/budget approval.
5. Record RPO/RTO only after repeated timed restore drills.

### 3. Can SecureID verify that an identity document is genuine?

**Current boundary**
- Upload, storage, user-entered identity details, selective sharing, and on-device image OCR are not proof of authenticity.
- PR #94 is merged. The mobile app includes opt-in on-device OCR for JPG/PNG, selectable English/Hindi/bilingual recognition, local PDF text-layer extraction, and scanned-PDF page rendering with on-device OCR (30-page cap). Local expiry reminders are opt-in. The user previously confirmed English/Hindi image OCR previews and expiry reminders on a Vivo T1 5G.
- Automated tests cover PDF page sequencing, per-page temporary-image cleanup on success/failure, page limits, blank pages, source-PDF cleanup, and no automatic profile persistence or third-party OCR upload. Physical-device cache inspection, controlled network/storage inspection, notification permission granted/denied, and upgrade compatibility remain open.

**Required sequence**
1. Keep OCR privacy/temporary-file tests and unsupported-device/error handling in the release suite.
2. Keep every OCR result labelled as an unverified extraction; never auto-save extracted fields.
3. Add institution-issued ID review as a distinct workflow with reviewer identity, evidence, decision, timestamp, and audit history.
4. Integrate government/third-party verification only after legal authorization, approved provider credentials, contracts, security review, and a real test environment.
5. Verify provider signatures, TLS, timeout/retry behavior, data minimization, auditability, and failure states before enabling any verified badge.

**Permitted statement today:** SecureID can manage and selectively share user-provided documents and can locally extract text from supported images. It does not currently certify PAN, Aadhaar, passport, certificate, or other government-document authenticity.

### Staff attendance QR — local implementation status

- The native Android/iOS app has a live-camera-only attendance scanner. The attendance screen does not choose or upload QR images from the photo gallery.
- An active institution administrator, reviewer/teacher, or Warden with MFA can open a staff session, show its QR, rotate/close it, and review check-ins. Active staff can check in once per session. The server scopes each challenge to the institution, stores only its hash, expires it after 20 seconds, invalidates the previous code when rotating, and audits check-ins.
- Expiry and replay controls reduce misuse; they cannot prove that a live camera is viewing a physical display. Someone could scan a photo of the currently valid code with another device before it expires. Display codes under staff supervision; do not describe attendance as photo-proof.
- Automated integration tests cover MFA, role and institution isolation, invalid/rotated/expired/duplicate codes, session closure, and audit-backed records. Production release, Android/iOS builds, and physical-device camera permission/scan tests remain open.

### 4. Can college staff access only what they are allowed to access?

**Required evidence**
- Role and institution membership matrix covering Owner, institution admin, admission reviewer, HOD, Warden, and student.
- Server-side authorization tests for every institution-scoped endpoint, including cross-college and cross-student isolation.
- Audit records for staff reads, exports, decisions, role changes, and membership changes.
- College onboarding and offboarding process, periodic access review, and emergency access revocation.
- Student consent and a clearly limited disclosure view for each workflow.

**Implementation sequence**
1. Map every existing institution route and permission to a role matrix.
2. Add or close authorization gaps with tests before adding more screens.
3. Deliver institution onboarding, reviewer assignment, admission/document review, and auditable decisions.
4. Connect existing Warden hostel inventory to student/institution records only after authorization boundaries are tested.
5. Pilot with synthetic data, then one institution under a written agreement.

### 5. Can the college run its admission and student workflows on SecureID?

**Required workflow**
- Institution registration and operator approval.
- Institution admin and staff invitations with least-privilege roles.
- Student application and document submission.
- Review, request-correction, approve/reject, and status history.
- Confirmed enrollment record.
- Hostel allocation connected to the enrolled student, with occupancy history.
- Institution reports and export with access audit.
- Support, dispute, correction, retention, and deletion processes.

**Commercial boundary**
- The intended model is institution subscriptions, institution-paid admission service fees for confirmed enrollments, optional premium storage, and transparent sponsorships.
- Basic student access should remain free where feasible.
- Monetization work must remain draft/inactive; no payment gateway, live charge, or paid infrastructure without separate explicit approval.
- Never charge students automatically for institution admission fees.

## Prioritized implementation backlog

### P0 — trust and safety gates (before onboarding real student records)
- [ ] Re-run the full production security test suite against the current release commit; attach current run links and record manual test evidence separately.
- [ ] Independent penetration test; remediate and retest findings.
- [ ] Test account A/B isolation for every document, identity, share, institution, and admin API.
- [ ] Test actual old-session-cookie replay after logout and session revocation.
- [ ] Verify MFA, recovery, CSRF, rate limits, upload validation, share expiry/revocation, cache headers, and alert delivery.
- [x] Establish a private off-platform encrypted artifact workflow; last seven scheduled uploads succeeded, with 30-day retention.
- [ ] Investigate schedule delays and add verified stale-backup/failure alerting.
- [ ] Restore the actual off-platform artifact in isolation and verify a synthetic document; keep this as a launch blocker until proven.
- [ ] Verify production encryption keys and separate key custody without copying secrets into Git, chat, or logs.
- [ ] Complete legal operator, contact, retention, vendor/DPA, processing-region, rights, complaint, incident, and deletion facts; obtain jurisdiction-appropriate legal review before publishing the privacy notice.
- [ ] Confirm the data-deletion and backup-retention behavior with synthetic accounts.

### P1 — institution pilot readiness
- [ ] Complete a server-side role/permission matrix and endpoint authorization tests.
- [ ] Complete college onboarding and staff invitation/revocation.
- [x] Complete auditable admission and document review workflows.
- [ ] Connect hostel allocation to approved student records without weakening Warden boundaries.
- [x] Implement the mobile API client for native sign-in/session, MFA, identity profile, vault upload/download/delete, sharing, and security/session endpoints.
- [ ] Complete physical-device acceptance tests for login, MFA, vault, upload/download/delete, sharing, revocation, offline/error states, session expiry, and camera-only attendance QR scanning.
- [x] Complete automated OCR cache/partial-download/temporary-file cleanup and no-upload checks; local PDF text-layer extraction and scanned-page OCR are implemented with a 30-page cap and temporary-file cleanup. Physical-device validation remains open.
- [ ] Complete notification permission granted/denied tests and native upgrade compatibility.

### P2 — scale and product expansion
- [ ] Migrate SQLite to PostgreSQL with a tested migration, rollback, backup, and data-integrity plan before multiple replicas.
- [ ] Add shared/distributed rate limiting and coordination before horizontal scaling.
- [ ] Add institution analytics and admission reporting after workflows are stable.
- [ ] Add a digital identity card/QR only with server-side, auditable verification semantics; a QR code alone is not proof.
- [x] Build monetization foundation behind inactive/draft state; do not enable payment collection.
- [ ] Add document categories, expiry, OCR-assisted field suggestions, and duplicate detection only where they improve the existing Vault; do not create a duplicate vault.

Checklist count for this audit: 25 items total; 5 complete with implementation or local evidence and 20 remain open for production evidence or additional scope.

## Hard constraints and change controls
- Preserve existing user documents and existing Vault, Share ID, Share Management, Security Center, and Warden features. Improve and integrate; do not create duplicate modules or remove current capabilities.
- Do not change the existing visual theme or user-facing text unless a specific UX change is approved.
- Do not add a paid Railway resource, paid external service, payment gateway, or paid API without separate explicit approval.
- Do not change production secrets, rotate encryption keys, run a restore against live data, or migrate production data without a reviewed runbook and explicit approval.
- Work through small reviewable PRs. Run CI and inspect the exact diff before merge. Deploy only after release checks pass; do not infer deployment success from a queued build.
- Keep Google Play submission/publication out of scope until separately requested.
- Never invent legal facts, provider authorization, penetration-test results, RPO/RTO, or user acceptance evidence.

## Evidence record template

For every completed gate, record:
- Requirement and test case:
- Environment and commit SHA:
- CI/manual test link:
- Synthetic test account/data only:
- Result and timestamp:
- Reviewer/operator:
- Remaining limitations:
- Related deployment ID (if deployed):

## Local evidence recorded on 2026-11-21

### P1 — auditable admissions and document review
- Requirement and test case: `tests/student-admissions.integration.test.js` and `tests/college-pilot.integration.test.js` cover consent, encrypted application storage, duplicate protection, account/institution isolation, decision history, reviewer authorization, audit visibility, and cross-account denials.
- Environment and commit SHA: local release candidate based on production `4f4beb41a02cb48576b2cf7e2df6e550aacab46d`.
- CI/manual test link: PR #228; CI and manual institution onboarding evidence must be recorded separately.
- Synthetic test account/data only: automated in-memory fixtures; no production student records used.
- Result: local `npm test` passed 193/193 on 2026-11-21; real-institution onboarding remains open.
- Reviewer/operator: local automated test runner; independent release review is not represented.
- Related deployment ID: none.

### P1 — OCR temporary-file cleanup and no-upload controls
- Requirement and test case: `tests/mobile-ocr-privacy.test.js` verifies cache and partial-download cleanup, plaintext deletion on success/failure, opt-in image/PDF OCR, and no upload/profile persistence of extracted text; `mobile/tests/scanned-pdf-ocr.test.mjs` verifies sequential page processing, per-page cleanup on success/failure, page limits and blank-page handling.
- Environment and commit SHA: local release candidate based on production `4f4beb41a02cb48576b2cf7e2df6e550aacab46d`.
- CI/manual test link: PR #228; device error-state checks remain open.
- Synthetic test account/data only: automated local tests and temporary files; no production account or document used.
- Result: the current main branch includes local PDF text-layer extraction and scanned-PDF OCR; current mobile regression checks are run by SecureID CI. No physical-device result is claimed by this automated evidence.
- Reviewer/operator: local automated test runner; no device test is claimed.
- Related deployment ID: none.

### P2 — inactive monetization foundation
- Requirement and test case: `tests/secureid-monetization.integration.test.js` checks Owner/MFA access, idempotent ledger entries, labelled sponsorships, and draft-by-default state.
- Environment and commit SHA: local release candidate based on production `4f4beb41a02cb48576b2cf7e2df6e550aacab46d`.
- CI/manual test link: PR #228.
- Synthetic test account/data only: automated in-memory fixtures; no real payment or sponsor data used.
- Result: local `npm test` passed 193/193 on 2026-11-21; no payment gateway, live billing, or collection was enabled.
- Reviewer/operator: local automated test runner.
- Related deployment ID: none.

### P1 — camera-only attendance QR implementation
- Requirement and test case: `tests/institution-staff-attendance.integration.test.js` checks MFA/role/institution isolation, short expiry and rotation, duplicate check-ins, session closure, audit events, and that the mobile scanner has no gallery picker.
- Environment and commit SHA: local release candidate based on production `4f4beb41a02cb48576b2cf7e2df6e550aacab46d`.
- CI/manual test link: PR #228; Android/iOS physical-device checks are still required.
- Synthetic test account/data only: automated in-memory institution and user fixtures.
- Result: local `npm test` passed 193/193 on 2026-11-21; not evidence that the feature is already installed on a published mobile app.
- Reviewer/operator: local automated test runner; independent release review is not represented.
- Related deployment ID: none.

A checkbox is complete only when its evidence record exists. A successful build or healthy deployment alone is not proof that the five principal questions have been answered.


## Release-readiness update — 2026-12-31

- PR #409 was merged as `29b8017128ccfc5b381d937703496e389680148c`. It makes EAS-managed signed APK builds manual to preserve the free monthly build quota and updates mobile transitive dependency overrides for `tar`, `js-yaml`, and `ws`.
- The merged commit triggered SecureID CI, the standalone Android APK workflow, and the owner-console browser smoke workflow. The owner-console browser smoke completed successfully; SecureID CI and standalone APK build were still running at the time this update was prepared. Their results must be checked before treating this commit as fully validated.
- The production Railway deployment for this commit was observed in `BUILDING`; it is not recorded as deployed or healthy in this update.
- Reminder permission revocation is now reconciled into the Vault screen state: when Android notification permission is absent, scheduled reminders are disabled and the UI reflects the disabled state. Automated regression coverage is added for this state transition.
- Physical-device cache inspection, controlled network/storage inspection, notification permission grant/deny, signed-APK upgrade compatibility, real active-document off-site restore evidence, independent penetration testing, legal/privacy review, and institution acceptance remain external/manual release gates. They are not represented as completed by source changes or CI.
