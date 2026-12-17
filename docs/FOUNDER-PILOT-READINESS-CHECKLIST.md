# SecureID founder pilot-readiness checklist

Last evidence review: 2026-12-17 (updated after off-site restore, document-decryption tests, and production security checks)

This checklist separates verified engineering evidence from operator decisions and external proof. A checked item means the specific evidence exists; it does not imply that the whole product is certified or ready for a public launch.

## 1. Production reliability

Status: **Partially verified — latest code is deployed; cold-start behavior and external monitoring remain**

- [x] Latest SecureID source change for this evidence review is PR #261, merged as `65b6cba247673d0e55e7c983cd624cacde05fcf5`; Railway reported the production deployment completed and no pending deployment work.
- [x] Railway HTTP request records on 2026-12-14 show repeated `GET /api/health/ready` responses with HTTP 200.
- [x] The 24-hour Railway HTTP error review recorded zero HTTP 5xx responses at the time of the check. This is an observation for that window, not a guarantee of uptime.
- [x] Railway environment status reported zero recent deployment failures, zero warnings, zero critical issues, and no pending work.
- [ ] Investigate and document cold-start/wake-up behavior. Railway has application sleep enabled; the environment status showed the deployment sleeping while readiness requests were recorded as 200 when served.
- [ ] Re-test duplicate hostel-room creation against the deployed version using an authorized synthetic institution account; CI coverage is not a substitute for production acceptance.
- [ ] Establish external uptime and error alerts with a verified recipient.

## 2. Backup and document recovery

Status: **Off-site artifact integrity, isolated database restore, exact document mapping, and synthetic application-level AES-GCM decryption verified; real user-document recovery remains unproven**

- [x] Private backup-vault repository and off-site restore workflow are configured.
- [x] Private vault workflow run `49298397823` (#39) passed on 2026-12-14; it retrieved the encrypted artifact, checked its manifest/hash, and completed the isolated restore verification.
- [x] The isolated restore verified SQLite integrity (126 tables), encrypted artifact integrity, and that the document record-to-blob mapping checks passed; the source artifact contained zero active document records and zero document blobs.
- [x] PR #261 merged as `65b6cba247673d0e55e7c983cd624cacde05fcf5`; an isolated integration test restores a synthetic AES-256-GCM document, decrypts it with the same application helper used by document routes, and rejects tampered ciphertext.
- [ ] Verify recovery of a real active user document. The production artifact used in the off-site drill contained zero active document records and zero document blobs; the synthetic test is not evidence of real-user document recovery.
- [ ] Create/use an isolated non-production environment and an approved synthetic active-document backup artifact for a full off-site document recovery drill. The connected Railway project currently has only its production environment; do not insert synthetic records into production to satisfy this check.
- [ ] Record recovery-point and recovery-time objectives, key custodian, retention and expiry process.
- [ ] Confirm the actual on-volume backup interval/retention overrides and the alert path; secret values remain redacted in the connected Railway view.

Retention distinction: the private backup-vault workflow retains its encrypted artifact for 30 days; the separate app-repository backup workflow retains its artifact for 7 days. These are separate artifacts and neither replaces a separately tested, durable disaster-recovery service.

Never run a restore drill over the live production database and never place the backup encryption key in GitHub or this repository.

## 3. Security and operational reliability

Status: **Recent automated security checks passed; independent and device/operator checks remain**

- [x] PR #255 added restore-failure atomicity tests: wrong-key/tampered backups are rejected without changing the existing database or document bytes.
- [x] PR #256 added an authenticated, rate-limited, single-flight off-site restore-drill endpoint that streams the supplied encrypted artifact into isolated temporary storage.
- [x] PRs #258–#261 strengthened restored blob-byte verification, exact record-to-blob mapping, portable restored paths, application AES-GCM decryption, and tamper rejection.
- [x] The 2026-12-14 passive OWASP ZAP report contained 0 High, 0 Medium and 0 Low alerts (4 informational alerts); this was a passive scan, not an independent penetration test.
- [x] Recent CI for PR #261 passed all 7 required checks, including build/lint, CodeQL, owner-console browser and visual smoke checks.
- [x] Automated CI coverage exists for logout/session revocation with old-token replay, account-scoped document listing and cross-account document-download denial, plus share expiry/revocation and cross-account document-share revoke denial.
- [ ] Complete controlled-account acceptance for registration, email verification, account deletion and all share-management endpoints; production acceptance remains separate from synthetic CI coverage.
- [ ] Verify alert delivery end-to-end and missed-backup alerting.
- [ ] Continue reviewing privacy-minimized production logs, 5xx rates and cold-start behavior.
- [ ] Commission an independent security/penetration test before broad public onboarding.
- [ ] Keep one API replica while production uses SQLite and process-local rate limits.

## 4. Privacy and legal readiness

Status: **Blocked on operator facts and qualified review**

- [x] A privacy notice engineering draft exists and is explicitly marked not for publication.
- [x] Draft describes the private encrypted artifact workflow and accurately distinguishes successful isolated database restore from the still-unproven recovery of an active document blob.
- [ ] Supply the legal operator/controller name and jurisdiction.
- [ ] Supply a monitored privacy/support contact and the canonical public domain.
- [ ] Confirm data categories, purposes, lawful basis/consent flow, retention, deletion, backup expiry and provider contracts/processing locations.
- [ ] Decide target audience/minimum age and any applicable parental-consent process.
- [ ] Define data access/correction/export/deletion request handling and incident/breach response.
- [ ] Obtain qualified legal review and operator sign-off before publishing the notice or onboarding real users.

Do not fill legal placeholders with guessed names, addresses, dates, retention periods or compliance claims.

## 5. Institution verification

Status: **Manual evidence required**

- [ ] Verify each institution against authoritative records.
- [ ] Verify the representative's authority to act for that institution.
- [ ] Obtain and retain a signed pilot/partnership agreement.
- [ ] Confirm institution administrator identity and least-privilege access.
- [ ] Test institution onboarding and student-review workflows using synthetic data.
- [ ] Do not label a college as a partner or verified until evidence and approval are recorded.
- [ ] Do not label a student or document as government-verified without an authorised provider and real verification evidence.

## 6. Native mobile integration

Status: **Backend integration and owner-reported physical-device core flow verified; cleanup fix merged, fresh-build/device checks remain**

- [x] Mobile API client targets the current SecureID Railway API.
- [x] Mobile TypeScript check passed in PR #209 CI.
- [x] Native sign-in obtains a native session token and stores it in Android secure storage.
- [x] Mobile client includes session, MFA, identity profile, document upload/download/delete, sharing and security/session API calls.
- [x] Mobile screens use the API client for the Vault and Secure Sharing flows.
- [x] Owner confirmed physical-device acceptance with a synthetic account: sign in, receive/verify MFA, upload, list, download, share, revoke, logout and re-login.
- [x] PR #301 merged as `7110954eb59eea7977bebc1d6ce13761a2d93226`; normal document downloads now use a dedicated cache prefix and stale files are cleaned at app startup.
- [ ] Verify the cleanup behavior on the exact fresh Android build, including app termination during an interrupted download.
- [ ] Complete a fresh internal Android build and test the exact build against production without using real identity documents. EAS-signed and standalone APK builds for the PR #301 merge commit were started on 2026-12-17; artifact availability and device acceptance remain unverified.
- [ ] Do not publish an APK/AAB or claim store readiness until the owner explicitly approves release preparation.

## 7. Scale preparation and controlled college pilot

Status: **Scale plan and pilot preparation; no expansion approval**

### Scale preparation

- [ ] Keep one API replica while production uses SQLite and process-local rate limits.
- [ ] Prepare a managed PostgreSQL migration plan with data validation, rollback, backup and downtime procedures before considering multiple replicas.
- [ ] Plan shared/distributed rate limiting and independently managed background jobs.
- [ ] Evaluate durable encrypted object storage and retention controls only after the provider, region and cost are approved.
- [ ] Define capacity/load-test targets and monitor database size, document volume, CPU, memory, HTTP 5xx, wake-up latency and backup age.
- [ ] Produce a realistic zero-budget pilot capacity estimate and a paid-growth cost estimate; do not activate paid services without explicit approval.

### Controlled college pilot

- [ ] Choose one pilot institution and obtain written permission.
- [ ] Define the pilot scope, duration, support contact, participating roles and success criteria.
- [ ] Prepare a demo using synthetic students and synthetic documents.
- [ ] Prepare onboarding instructions, support/escalation process and incident contact.
- [ ] Agree on data ownership, retention, deletion and exit/offboarding with the institution.
- [ ] Run a limited acceptance pilot before broad public promotion.
- [ ] Review feedback, reliability, support burden and costs before expanding.

## Current release decision

**No broad public launch recommendation yet.** The remaining technical blockers include an off-site recovery drill with an active synthetic document in a non-production artifact, cold-start/wake-up verification, remaining authenticated acceptance coverage, and the outstanding physical-device checks/fresh internal Android build. Privacy/legal sign-off, verified institution authority, a signed pilot agreement, and the operator's support/incident contacts are separate gates.

Production merges, deployments, secrets, Railway variables, production data, paid services and public app-store releases require the project owner's explicit approval.
