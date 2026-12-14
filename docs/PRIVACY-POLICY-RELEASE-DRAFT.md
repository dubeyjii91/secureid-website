# SecureID Privacy Notice — Release Draft (Not for publication)

> **Release blocker:** This is an engineering draft, not approved legal copy. Replace every `[REQUIRED BEFORE PUBLICATION]` item, confirm the actual production configuration, and obtain privacy/legal review before linking this notice in Google Play or onboarding real users.

**Effective date:** [REQUIRED BEFORE PUBLICATION]  
**Service operator / data controller:** [REQUIRED BEFORE PUBLICATION: legal name and jurisdiction]  
**Contact:** [REQUIRED BEFORE PUBLICATION: monitored privacy/support email and postal address if required]  
**Public service URL:** [REQUIRED BEFORE PUBLICATION: canonical HTTPS origin]

## 1. What SecureID does

SecureID provides account access, email verification and multi-factor authentication, a personal document vault, document sharing with expiry/revocation controls, session management, biometric app locking on supported Android devices, and security notifications. SecureID does not itself establish that a government identity document is authentic. Any future government or institution verification integration must be described separately after authorization and privacy review.

## 2. Information the service may process

The current application implementation can process the following categories when a user supplies or uses them:

- **Account and authentication:** email address, password verifier (passwords are hashed rather than stored as plaintext), email verification and MFA challenge metadata, recovery data, and account status.
- **Session and security data:** session token hashes, session creation/expiry and last-activity timestamps, MFA/trusted-device state, limited user-agent information, a keyed hash of the network address for security/session controls, and security events/notifications.
- **Documents and sharing:** uploaded file contents, filenames, MIME types, sizes, document metadata, share-link identifiers/tokens in protected server-side form, share expiry/revocation state, and access events.
- **Identity profile data:** only information a user chooses to enter or provide for identity-sharing features. Do not upload government identifiers unless the feature is explicitly enabled and the user has reviewed the applicable notice.
- **Preferences and diagnostics:** privacy/security notification preferences and operational events needed to maintain service security and reliability.

The Android app uses the device's local biometric capability to gate access to the app. Biometric templates are handled by the operating system/device authentication APIs; SecureID does not receive a fingerprint or face scan. The app stores its native session credential in Android secure storage.

## 3. Why information is used

Information is processed to create and protect accounts, deliver verification codes, authenticate users, store and retrieve user-requested documents, create and revoke time-limited shares, manage sessions, respond to support requests, detect abuse, maintain backups, and operate and secure the service. Any optional analytics must remain disabled unless the exact analytics provider, data collected, purpose, consent mechanism, and opt-out behavior are verified and disclosed here.

## 4. Document protection and sharing

The server is configured to encrypt document content at rest using an operator-managed encryption key. Access is restricted through authenticated API checks. A user-created share may expose the selected document to anyone holding its share link until it expires or is revoked; users should treat such links as sensitive. Do not claim end-to-end encryption: the service processes uploaded documents on its server.

**Before publication:** verify the production encryption-key configuration, backup-key custody, storage permissions, share-link entropy, expiry defaults, and actual deletion/backup retention behavior.

## 5. Service providers and disclosures

Provider inventory (engineering reference only; not a verified contract inventory). Exact production provider selections, legal entities, subprocessors, contracts and processing locations require operator confirmation before publication:

- **Railway** for the API, SQLite database, and encrypted document storage. The production service and its persistent volume are configured in Railway's SFO region in the United States. Railway's current privacy notice is available at https://railway.com/legal/privacy. Confirm the applicable Railway contracting entity, service terms, data-processing agreement, and any subprocessors before publication.
- **Brevo** for transactional email delivery. Production startup logs report Brevo as the selected email provider. Email addresses, verification/MFA/recovery/security message content, and delivery metadata may be processed to send those messages. Brevo's privacy notice is https://www.brevo.com/legal/privacypolicy/ and its DPA is included in its terms at https://www.brevo.com/legal/termsofuse/#appendix-3-data-processing-agreement-dpa. Confirm the active Brevo account entity, processing region, enabled features, and signed DPA before publication.
- **Resend (conditional)** may be used for transactional or backup-alert email if `OTP_DELIVERY=resend` or `RESEND_API_KEY` is active in the relevant production path. It would process recipient email addresses, message content, and delivery metadata. Its privacy notice is https://resend.com/legal/privacy-policy and its DPA is https://resend.com/legal/dpa. Confirm whether it is enabled and which message categories it receives.
- **SMTP provider (conditional)** may be used for backup-alert email if the production SMTP host/user/password settings are active. Identify the actual SMTP provider, its legal entity, processing region, retention, and privacy notice before publication.
- **Google Safe Browsing (conditional)** receives a user-submitted URL from the URL-reputation feature if `GOOGLE_SAFE_BROWSING_API_KEY` is configured. Its API documentation is https://developers.google.com/safe-browsing. Verify the production setting and applicable Google terms before publication. If no key is configured, the server downloads the OpenPhish public feed and compares the submitted URL locally; the URL is not sent to OpenPhish.

Expo/EAS is used to build the Android application; it is not identified as a runtime recipient of users' documents by the current app architecture. Do not list build infrastructure as a user-data processor unless runtime telemetry or another data flow is later enabled.

**[REQUIRED BEFORE PUBLICATION]** The service operator must verify the exact provider legal entities, active contracts/DPAs, subprocessors, processing locations, international-transfer safeguards, and any other provider that receives personal data. The Railway region describes the configured production volume, not necessarily every provider's processing or support location.

SecureID may disclose information where required by law, to protect users or the service from abuse, or as part of a business transfer subject to appropriate safeguards. The final wording must be reviewed for the operator's jurisdiction.

## 6. Retention and deletion

Account, session, document, share, security-event, email-provider, and encrypted-backup retention periods must be defined and disclosed before launch. The application includes account deletion and document deletion workflows, but the operator must verify what is removed immediately, what remains in encrypted backups, how long backups are retained, and when provider logs expire.

The application code defaults to an encrypted on-volume backup every 24 hours and retention of the 7 most recent on-volume backup files. These defaults can be overridden by `BACKUP_INTERVAL_HOURS` and `BACKUP_RETENTION_COUNT`; the operator must confirm the actual production values before stating a maximum retention period. The primary on-volume backups are stored under the Railway persistent volume's `/data/secureid-backups` directory. A separate private GitHub repository (`dubeyjii91/secureid-backup-vault`) stores encrypted off-site workflow artifacts with 30-day retention; its 2026-12-14 workflow run #39 completed an isolated restore drill after artifact manifest/hash verification. The isolated restore verified SQLite integrity and exact document record-to-blob mapping. PR #261 also added a synthetic AES-256-GCM document restore/decryption integration test using the application's actual document decryption helper, including rejection of tampered ciphertext. However, the production artifact used for the off-site drill contained zero active document records and zero document blobs. Therefore, recovery of a real user document remains unproven; the synthetic test is not a substitute for a production-like artifact containing an active document. The separate app-repository backup workflow retains its artifact for 7 days; this is distinct from the private vault's 30-day artifact. The actual production override values and end-to-end retention/deletion behavior still require operator verification. Account deletion removes active account records and attempts to remove active encrypted document files; historical encrypted backups may continue to contain a prior copy until those backups expire or are securely destroyed.

**[REQUIRED BEFORE PUBLICATION]** Add concrete retention periods for each data category, verify production override values, specify the deletion/backup-expiry process and provider-log retention, verify the private artifact's retention/expiry and restore procedure, and document the recovery owner and key-custody process.

## 7. Your choices and rights

Depending on your location, you may have rights to access, correct, export, delete, or object to certain processing of personal information. The service must provide a working contact route and respond within the applicable legal time limits. Users can manage supported security-notification preferences and revoke active sessions and shares in the app.

**[REQUIRED BEFORE PUBLICATION]** Add the verified method for submitting privacy requests and the operator's response process.

## 8. Children

**[REQUIRED BEFORE PUBLICATION]** The operator must decide whether SecureID is directed to children, the minimum permitted age, and any parental-consent process required by the target jurisdictions and Google Play declarations. Do not publish until this is settled.

## 9. Security incidents

The operator maintains technical and organizational safeguards intended to protect account and document data. No online service can guarantee absolute security. The operator must document incident response, user/regulator notification triggers, and a monitored contact channel before launch.

## 10. Changes

Material changes to this notice should be dated and communicated through the service where required by law.

---

## Mandatory operator sign-off before publication

- [ ] Legal operator name, jurisdiction, address, and monitored privacy contact supplied.
- [ ] Production domain and effective date supplied.
- [ ] Production hosting and email providers/locations verified and listed.
- [ ] Data categories, optional analytics, retention, backup expiry, and deletion behavior checked against production.
- [ ] Children/age-rating and target-audience position confirmed.
- [ ] Applicable Indian DPDP Act/rules and other target-market obligations reviewed by qualified counsel.
- [ ] Privacy request and breach-response workflows tested.
- [ ] Google Play Data safety answers reconciled against this notice and actual release binary.
