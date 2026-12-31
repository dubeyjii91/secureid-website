# SecureID feature inventory

**Last checked:** 31 December 2026  
**Source of truth:** current `main` branch and the production app at `https://secureid-production-b732.up.railway.app/`  
**Current database:** SQLite on the existing Railway `/data` volume. PostgreSQL migration is not live.

This document describes what the code currently contains and separates production features from features that still need a partner, secret, external approval or merge. A feature being present in source does not mean a user has permission to access it or that an external provider is configured.

## Production web app

### Account and security
- Account registration, sign-in and password recovery.
- Email verification and email OTP multi-factor authentication when the delivery provider is configured.
- Server-side sessions, sign-out/revocation, active-session review and account security controls.
- Security dashboard with score/summary, privacy settings and recent security activity.
- Safety Check for reviewing a website/address.
- Emergency wallet lock/unlock.
- Selective identity and institution-credential sharing, 15-minute link expiry and per-link revocation; public credential shares re-check issuer revocation and active student membership at view time. Students can share only their own active, non-revoked institution-issued certificates after explicit confirmation.

### Identity and document wallet
- Identity profile and selective sharing of identity claims (including name, age, DOB, address, email, phone, SecureID/identity ID, institution/student details, masked government ID and verification status).
- Share ID links and secure document-sharing workflows; users choose the claims, institution-issued certificate or documents and consent before sharing. Credential details are exposed only when a currently active institution certificate is explicitly selected.
- Existing Document Vault: upload, list, category, search/filter, document metadata and expiry handling.
- Encrypted document storage and authenticated owner-scoped document access.
- Optional OCR preview for supported image/PDF inputs in the web Vault/SmartFill flow. OCR is text extraction only; it is not document authenticity or government verification.
- Universal SmartFill workspace: reusable identity/contact/address/education fields, manual field mapping, validation, user review and explicit consent before values are used.
- Vault OCR candidates can be reviewed and explicitly approved before they are saved as encrypted SmartFill data. OCR text is not automatically saved to the identity profile.
- SmartFill deliberately does not fill passwords, OTPs, PINs, CAPTCHA, checkboxes/radio controls or browser file-upload inputs. Third-party sites must still receive a photo/signature/document through the user's own file selection.

### School, college and family workflows
These require the appropriate active institution membership/role; they are not all shown to every ordinary account.
- School/College Management and institution membership/workspace.
- Institution admissions, student records, institution staff and academic workflows.
- Native Android School workspace includes institution-scoped teacher/staff app access management: principals can link verified SecureID accounts and suspend or restore mobile attendance access.
- Institution Management modules in the current source: Students, Admissions, Staff, Academics, Finance/Fees, Homework/Assignments, Notices, Service Queue, Library, Academic Calendar, Examinations, Grievances/Helpdesk, Certificates, Reports/Exports, department tasks and School Posts. Schools/colleges have no HR workspace; platform HR records are not part of institution operations.
- Hostel/Warden inventory and occupancy/history workflows.
- Native Android student admission request and review tracking use the same institution authorization and consent workflow as web.
- Native Android workflows include student hostel applications, institution review, room inventory creation and approved bed allocation. The website retains the broader hostel fee ledger, occupancy history, and check-in/check-out controls.
- Native Android workflows include official scholarship portal handoffs and institution scholarship publishing/application/review.
- Native Android student services include scheduled calendar events, library catalogue/active loans, book reservations when inventory is exhausted, grievance submission and replies, queue tokens and service appointment requests. Institution staff controls for the library catalogue, counters and reporting remain website workflows. Appointment review (confirm/reject, complete/no-show/cancel with required notes) is available in the native service workspace to institution administrators and reviewers. Scholarship document previews and audit review remain available in the web workspace.
- Native Android institution task screen supports department task assignment, progress submission and approval/return, enforced by the same institution-scoped API permissions as the web workspace. The landing screen selects a separate institution administrator view and institution-type label for schools, colleges and universities.
- Native Android QR camera check-in, push/device integrations and biometric session lock are app-only device workflows. Owner console, CSV bulk import, ERP webhook setup, full reports/exports, and advanced operations remain website workflows. The mobile app links into shared records where its native screens are available; these platform-specific screens are listed here to avoid implying identical controls everywhere.
- Parent Portal with authorized linked-child access to published attendance, fee, homework, results, school notices, active transport assignments, upcoming academic-calendar events and scheduled examinations. Parent access is read-only, institution/feature-scoped and requires an active link/membership. Calendar visibility is limited to all-student audiences; examination schedules are limited to registration/scheduled/marks-entry/published states.
- Institution staff invitations: principals can create expiring one-time invitation links for new SecureID accounts; acceptance requires a verified matching email and MFA, with token hashes stored server-side.
- Faculty workload allocation: institution administrators can assign weekly lecture, lab, tutorial, project-supervision and administrative hours by faculty member, department, academic year and term; faculty can view their own assignments and administrators can close, cancel or reactivate allocations. Changes are recorded in the institution HR audit log. Faculty leave requests, approval/rejection and staff attendance are provided by the existing HR workspace.
- Student offboarding and retention: graduation/withdrawal suspends institution access, withdraws active course enrolments and revokes parent-portal links. Attendance, fees, exam and review history remain retained; SecureID does not automatically delete institutional records.
- Owner-controlled institution offboarding/reactivation: offboarding suspends memberships and subscription access, revokes pending staff invitations, parent links and student file-preview consent, and closes open attendance sessions. Reactivation restores only memberships that were active before offboarding; revoked invitations and consents stay revoked. Institution records are retained and are not automatically deleted.
- Student-facing Scholarship Finder: domicile/study-level filters, official Bihar PMS/Jharkhand e-Kalyan/NSP links, and a local document-readiness checklist. Students still submit on the government portal; SecureID does not submit the form.
- Partner/institution-funded scholarship publishing and applications. Student institution review shares metadata by default; an optional, separate 30-day consent lets active institution reviewers preview the encrypted file. Students can revoke access, and every preview attempt is audited. This is not a government scholarship submission service.

### Owner / Admin
Owner-only and MFA-protected controls include:
- User/account administration and platform health.
- Owner document administration.
- Institution partnership/readiness and evidence checks.
- Test-institution cleanup preview/execute with audit-backed completion and preservation checks.
- Owner-only manual revenue ledger and sponsorship records; live charges and sponsored-content delivery remain disabled.
- Draft institution plan catalogue (Free Pilot, Starter, Growth, Enterprise) and owner subscription overview are in review; proposed prices are not purchasable and do not activate paid services.
- Institution storage usage is metered for active members. Owner-configurable plan quotas are enforced atomically during Document Vault uploads only after a quota is explicitly configured; unset quotas preserve existing upload behavior. Accounts with multiple active institution memberships are not assigned an ambiguous shared quota.
- Institution admission approval creates an auditable fee assessment billed to the institution. If no owner-recorded institution agreement exists, the assessment remains awaiting terms. No student charge, payment-gateway call, automatic billing or collection is enabled. The SecureID Owner can mark a pending assessment as manually received or void it; each one-way transition is audited; marking received creates one idempotent paid admission-service-fee ledger record, while void creates none. Neither action calls a gateway or charges a student.
- SecureCloud/project controls that fail closed when a real isolated deployment worker is not configured.

## Operational status and limits

| Area | Actual status |
|---|---|
| Production hosting | Railway SecureID service; PR #410 commit `194b2e407122425f1065d864260c860c6f2dccc4` deployed successfully on 2026-12-31. No staged/pending Railway deployment work remains. Application sleep/cold-start behavior remains an operational check |
| Database | SQLite on the existing persistent volume |
| PostgreSQL | Read-only migration preflight and migration plan only; no live PostgreSQL service or database switch |
| Object storage | Encrypted S3-compatible mirror adapter, signed requests, missing-local recovery, deletion cleanup and idempotent backfill are implemented; the existing Railway bucket is provisioned in Singapore. Runtime mirror remains disabled until storage usage is explicitly approved; local persistent volume remains primary. |
| Encrypted backups | Existing encrypted backup/restore capability is present |
| Off-site scheduled backup | Private backup-vault workflow is active; run #39 passed on 2026-12-14 after artifact manifest/hash verification and isolated restore. SQLite integrity and mapping checks passed, but the source artifact contained zero active document records and zero blobs. The restore drill now explicitly labels this case `not_exercised_no_active_documents` rather than implying document recovery was verified. Private vault artifacts retain for 30 days; the separate app-repository artifact retains for 7 days. Real user-document recovery remains unproven until an active production document is present in a backup and recovered. |
| Payment gateway | Razorpay integration work is not active for live collection; merchant onboarding/KYC and provider secrets are prerequisites. No payment may be treated as paid without a verified gateway event. |
| SMS OTP | MSG91 branch is not merged/activated; provider credentials and a security review are required. Email OTP remains the configured MFA path. |
| Government scholarships | Scholarship Finder and official portal handoffs are live. Students apply and submit on the official scheme portal. SecureID does not submit Bihar PMS, Jharkhand e-Kalyan or NSP forms, does not handle portal passwords/OTPs/bank credentials and does not guarantee eligibility/approval. |
| Passport photo/signature attachment | Vault can store images, but SmartFill does not auto-attach files to third-party forms. The browser requires the user to choose files on the external portal. |
| Android / Play Store | Android preview app exists; no Play Store launch or production release is claimed. |

- Parent Portal academic visibility: upcoming student-facing calendar events and scheduled examination subjects are included in the linked-child read-only view; staff-only calendar events remain hidden.

## Pending work tracked separately
- PR #261: restored synthetic encrypted documents are decrypted through the application's actual AES-256-GCM helper; tampered ciphertext is rejected. The PR is merged and its production deployment completed.
- Backup recovery: off-site artifact integrity, isolated SQLite restore, record-to-blob mapping and synthetic application-level decryption are verified. Real user-document recovery remains unproven because the production artifact used for the drill contained zero active document records and zero blobs.
- Issue #91: core vault roadmap features are delivered; release-readiness remains open for non-production active-document recovery evidence, cold-start checks, authenticated acceptance, privacy/legal sign-off and institution pilot evidence.
- Issue #93: mobile image/PDF OCR and expiry reminders are delivered; automated PDF page cleanup and no-upload/no-profile-persistence checks exist. Physical-device cache inspection, controlled network/storage inspection, notification permission grant/denied tests and signed-APK upgrade compatibility remain open. PDF OCR is not an outstanding implementation task.
- Issue #121: monetization remains draft/manual and no live collection is enabled. Any remaining plan, quota or admission-fee workflow changes must preserve free basic access and institution-paid terms; payment activation requires separate explicit approval.

## Change-control rule
When a feature is added, changed or removed, update the implementation, tests and this inventory in the same pull request. Mark a feature **production**, **membership/role-gated**, **provider-dependent**, **in review**, or **not implemented** accurately. Never list a draft PR or an unconfigured integration as a live production feature.


### Sponsorship placement delivery controls
- Owner-created campaigns support only generic public-home, scholarship-information and institution-directory placements. Private identity, document-vault, student-record and sensitive-data targeting is not supported.
- Campaigns require a visible “Sponsored” label, approved short copy and HTTPS destination. They remain drafts until the Owner activates delivery; pause/ended states immediately suppress public delivery.
- Public placement feeds return at most three active campaigns within their schedule and expose no sponsor notes or user-specific data. No tracking pixels, behavioral targeting or payment gateway is enabled.
