# Institution API authorization audit

Audit snapshot: 2026-12-14  
Repository baseline: `main` at `65b6cba247673d0e55e7c983cd624cacde05fcf5`

## Scope

Reviewed the institution-facing route registrations and authorization helpers in:

- `server/institution-calendar.js`
- `server/institution-certificates.js`
- `server/institution-exam-services.js`
- `server/institution-examinations.js`
- `server/institution-fee-gateway.js`
- `server/institution-fee-refunds.js`
- `server/institution-grievances.js`
- `server/institution-hr.js`
- `server/institution-library.js`
- `server/institution-modules.js`
- `server/institution-partnership.js`
- `server/institution-queue.js`
- `server/institution-reports.js`
- `server/institution-school-posts.js`
- `server/institution-student-lifecycle.js`
- `server/student-admissions.js`

The route handlers generally use authenticated sessions and production MFA middleware. Mutating browser-facing routes generally add same-origin enforcement. Institution membership checks require active membership and bind queries/updates to the route's institution ID. Feature-entitled modules also check the corresponding subscription feature before serving data or accepting changes.

## Role matrix observed in source

| API area | Read access | Create / request | Review / update | Administrative actions |
|---|---|---|---|---|
| Calendar | Institution admin, reviewer, read-only, student (audience-filtered) | Institution admin | Institution admin | Institution admin |
| Certificates | Institution admin, reviewer, read-only; students see only their own | Student | Institution admin or reviewer | Institution admin issues/revokes |
| Exam services / revaluation | Institution admin, reviewer, read-only, student (student rows scoped to self) | Student requests revaluation | Institution admin or reviewer | Institution admin / reviewer per review route |
| Examinations | Institution admin, reviewer, read-only, student (student registrations scoped to self) | Student registration | Institution admin moderates registrations; admin/reviewer enters marks | Institution admin configures exams, subjects, status and seating |
| Finance payment links | Institution admin; student only for own invoice | Institution admin or invoice-owning student | Provider webhook / payment reconciliation | Institution admin or student as constrained by invoice ownership |
| Finance refunds | Institution admin, finance manager, accounts | Finance roles only | Different finance user must review; requester cannot self-review | Finance roles |
| HR | Institution admin and reviewer; linked staff records are self-scoped | Reviewer may submit own leave | Institution admin | Institution admin for payroll, attendance and staff management |
| Library | Institution admin, reviewer, read-only, student | Admin adds books; admin/reviewer issues loans; student reserves | Admin/reviewer returns loans | Institution admin manages catalogue |
| Grievances | Institution admin, reviewer, read-only, student (student records/messages scoped to self) | Student creates; admin/reviewer/student can message within access checks | Institution admin/reviewer | Institution admin/reviewer |
| Queue / appointments | Institution admin, reviewer, read-only, student (student data scoped to self) | Student books appointments; admin/student can create queue tokens | Admin/reviewer manage counters and call-next; students can cancel only own waiting token | Institution admin manages counters |
| Reports | Institution admin only | — | — | Institution admin exports |
| School posts | Institution admin, reviewer, read-only, student (audience-filtered) | Institution admin | Institution admin | Institution admin |
| Student lifecycle | Institution admin, reviewer, read-only; students can read only their own guardians/status history | Institution admin | Institution admin | Institution admin manages guardians |
| Admissions | Applicant reads/withdraws own applications; institution admin reads institution queue | Applicant submits own application with explicit consent | Institution admin only | Approval creates institution-scoped student membership/profile |
| Partnership | SecureID owner for partnership verification/payment administration; active institution admin for own partnership status | SecureID owner | SecureID owner | SecureID owner |
| Core institution workspace | Admin/reviewer/read-only/student access varies by resource; student reads are filtered to own enrollment/attendance/finance/results | Institution admin for core academic, staff, finance and attendance management; student check-in is self-bound | Institution admin / reviewer / warden according to attendance operation | Institution admin for sensitive institutional operations and audit |

## Authorization invariants to preserve

1. A membership must belong to the authenticated user and requested institution, and be active.
2. Student reads must be constrained to the authenticated student, not a caller-supplied student ID.
3. Cross-institution object access must fail even when an object ID is known.
4. Mutations must be role-gated independently of UI visibility.
5. Entitled modules must fail closed when the institution feature is absent or inactive.
6. Finance refund requests must not be self-approved or self-recorded.
7. Sensitive response bodies should use private/no-store caching where implemented.
8. Public certificate verification and payment webhooks are intentionally not institution-session endpoints; their own verification mechanisms must remain enforced.

## Test coverage and remaining verification

Existing focused integration suites cover calendar, certificates, examinations, exam services, grievances, HR, library, queue, reports, school posts, student lifecycle and other institution workflows. Additional merged evidence includes:
- PR #247: cross-role student lifecycle authorization matrix.
- PR #248: real HTTP session revocation and account-isolation tests.
- PR #251: institution fee-refund authorization and lifecycle tests.
- PR #252: real HTTP core institution workspace authorization matrix, including staff-directory role boundaries, admin-only staff writes, cross-institution isolation, enrolled-course scoping, admin-only academic writes, and admin-only operations overview with private/no-store caching.
- PR #253: finance-report joins constrained by both invoice institution and student.
- PR #254: negative-path Razorpay webhook tests for wrong currency/amount, cancelled invoice settlement, and deterministic idempotency fallback.

The admission authorization coverage includes:
- consent and subscription-backed institution eligibility;
- applicant-only application listing and withdrawal;
- institution-admin-only application queue and review;
- denial of reviewer and cross-institution administrator access;
- approval creating the student membership and student profile;
- audit trail creation and encrypted-at-rest application payload handling.

This source review and the focused integration suites are not a substitute for a complete end-to-end test of every route and every role. Remaining work includes production acceptance using an authorized synthetic institution, exhaustive negative-path coverage for specialized routes not named above, real institution onboarding/offboarding and staff-invitation tests, and periodic access review. Partnership verification still requires authoritative institution evidence and a signed agreement. Do not interpret this matrix as a certification or guarantee that every possible authorization path has been exhaustively tested.
