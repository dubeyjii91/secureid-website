# SecureID — Google Play Data safety draft

> **Draft for operator review only. Do not submit this as a final Data safety declaration without checking the live production configuration, all SDK/network behavior, vendor contracts, and the app's actual user flows.** This is a technical inventory, not legal advice.

## Product and account scope

- Android application ID: `com.secureid.mobile`
- Expo SDK: `~54.0.0`
- Account creation and login are supported.
- Current Android Expo config declares no additional Android runtime permissions. The app uses the system document picker for user-selected files.
- The app does not currently claim government verification of PAN, Aadhaar, passports, or academic certificates.

## Data types that appear to be collected or processed

| Google Play data category | Data in SecureID | Purpose |
|---|---|---|
| Personal info — Email address | Account email; verification, MFA, password-recovery, and security-message destination | Account creation, authentication, recovery, security |
| Personal info — Other info / account identifiers | Internal account ID and account/profile fields actually enabled in production | Account management and access control |
| App activity — App interactions | Authentication events, MFA challenges, session creation/revocation, document and share actions, security events | Core features, fraud prevention, and account security |
| Files and docs | User-selected uploaded documents, filenames, MIME types, file sizes, and document/share metadata | Document vault, download, and user-directed sharing |
| Device or other IDs / diagnostics — verify exact classification | User-agent, connection metadata, session identifiers, and security logs processed by the service/host | Session management, abuse prevention, diagnostics, and security |

**Credential handling:** Users submit passwords for authentication. The server stores password hashes rather than plaintext passwords. Native session tokens are returned to the native client and stored in Android SecureStore; the server stores token hashes. Do not interpret hashing as meaning credentials are not collected.

**Analytics review:** The repository contains an optional analytics preference flag that defaults to off in the database and Privacy Center. A repository-wide search found no Firebase Analytics, Sentry, Mixpanel, Amplitude, PostHog, AdMob, or equivalent analytics SDK/event pipeline. Treat this as a codebase finding only; verify the final release binary, hosting-side integrations, and any manually enabled provider before answering the Play Console question.

**Email content:** Transactional messages may contain verification codes, MFA codes, recovery links, or security notifications. Production startup logs identify Brevo as the selected email-delivery provider.

## Data sharing and service providers

- **Railway:** production API hosting, SQLite database, persistent document storage, and operational infrastructure. The production volume is configured in the SFO region in the United States. Confirm the active contract, subprocessors, support/log access, and data processing terms.
- **Brevo:** transactional email delivery. Email addresses, message content, and delivery metadata may be processed for the messages listed above. Confirm the active account entity, data region, DPA, and enabled email features.
- **Resend (conditional):** backup-alert or transactional email may use Resend if the relevant production variables select it. Email addresses, message content, and delivery metadata would be processed. Privacy notice: https://resend.com/legal/privacy-policy ; DPA: https://resend.com/legal/dpa.
- **SMTP provider (conditional):** backup-alert email can use the configured SMTP host if no API provider is selected. Identify the actual provider and its processing region before submission.
- **Google Safe Browsing (conditional):** the server's URL-reputation feature accepts a user-submitted HTTP/HTTPS URL. If `GOOGLE_SAFE_BROWSING_API_KEY` is configured, that URL is sent to Google's Safe Browsing API for reputation checking. If no key is configured, the server downloads the public OpenPhish feed and compares the URL locally; the submitted URL is not sent to OpenPhish. Verify the production key setting before completing Data safety answers. Google documentation: https://developers.google.com/safe-browsing.
- **Recipients selected by a user:** when a user creates a document share, the selected recipient can access the document through the generated share link until it expires or is revoked. This is user-directed sharing, not advertising.
- Expo/EAS is used for build-time Android packaging and is not identified as a runtime recipient of users' documents by the current architecture.

Official provider notices:
- Railway: https://railway.com/legal/privacy
- Brevo: https://www.brevo.com/legal/privacypolicy/
- Brevo DPA: https://www.brevo.com/legal/termsofuse/#appendix-3-data-processing-agreement-dpa

## Security practices to confirm in Play Console

- App/API communication uses HTTPS/TLS in production.
- Passwords are stored as one-way hashes.
- Document content is encrypted at rest by the server's document-storage layer.
- Session tokens are stored hashed server-side; the Android native client stores its bearer token in SecureStore.
- Email MFA and session revocation are supported.
- Account deletion is available in the Android Security Center and through the public web resource: https://secureid-production-b732.up.railway.app/delete-account.html
- The production smoke test verifies the public deletion page and confirms an unauthenticated DELETE /api/account request is rejected after valid CSRF validation.

## Retention and deletion caveats

- Account deletion removes active account records and attempts to remove active encrypted document files.
- Historical encrypted backups may retain prior copies until those backups expire or are securely destroyed.
- The backup implementation defaults to one encrypted backup every 24 hours and seven retained backup files. Production variables `BACKUP_INTERVAL_HOURS`, `BACKUP_RETENTION_COUNT`, and `BACKUP_DIR` are configured but their values are redacted in the connected Railway view; the operator must verify the actual values before declaring a precise retention period.
- The private backup-vault workflow stores encrypted off-platform artifacts with 30-day retention. Its 2026-12-14 workflow run #39 completed an isolated restore drill after manifest/hash verification and confirmed SQLite integrity and passed the document record-to-blob mapping checks; the source artifact contained zero active document records and zero document blobs. PR #261 also added an isolated synthetic AES-256-GCM document restore/decryption test using the application's actual decryption helper, including tamper rejection. However, the production artifact used in the off-site drill contained zero active document records and zero document blobs, so recovery of a real user document remains unproven. The separate app-repository backup workflow retains artifacts for 7 days. Do not describe either artifact workflow as independently proven real-user disaster recovery. GitHub artifact expiry, quota, and workflow-run deletion remain residual risks.
- Verify Railway log retention and Brevo message/delivery metadata retention from the actual account settings and provider terms.

## Questions that must be answered before submission

1. Confirm the optional analytics preference is not connected to any external analytics/event collection, and verify no analytics, crash reporting, marketing pixels, session replay, or other tracking is enabled outside this repository.
2. Are any user documents or profile fields processed by additional integrations or manually accessed by support staff?
3. Which exact account/profile fields are collected in the deployed registration flow?
4. What are the actual production backup interval and retention count?
5. Is Google Safe Browsing enabled in production, and what retention/processing terms apply to submitted URL reputation checks?
6. What retention periods apply to Railway logs, Brevo messages, and delivery metadata?
7. Confirm whether the developer account is personal or organization, and whether any special declarations apply.
8. Review the final answers against the current Google Play Data safety form and privacy-policy requirements.

## Important

Do not claim that SecureID verifies government identity documents or provides certified identity assurance. An encrypted off-site artifact has been restored in isolation and synthetic encrypted-document decryption is covered by integration tests, but recovery of a real active user document remains unproven because the production artifact used in the drill contained no active document records or blobs. Do not claim that data is never shared: infrastructure providers and user-selected share recipients receive/process data as described above.
