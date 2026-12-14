# Android production release runbook

## Build the signed production AAB

1. Review the Android source and security changes for the exact release commit.
2. Run **Actions → SecureID CI → Run workflow** on a trusted branch and enable `build_android_production_aab`.
3. Confirm CI, dependency audit, Trivy, CodeQL, backup/restore smoke tests, and EAS production build all succeed.
4. Download the `secureid-android-production-aab` artifact and archive the AAB with the commit SHA in approved release storage. GitHub artifacts expire after 14 days.
5. Upload the AAB to a Google Play **internal testing** track manually. The workflow does not submit or publish to Play Console.

The production build uses the existing EAS project and remote Android signing credentials. Do not rotate the signing key; existing installs must be able to update.

## Release gates before Play Console submission

- Complete and approve `docs/PRIVACY-POLICY-RELEASE-DRAFT.md`; publish a public HTTPS privacy URL. The current file is a draft and is not a public policy.
- Verify the public account-deletion page at `https://secureid-production-b732.up.railway.app/delete-account.html` after deployment and list it in Play Console.
- Confirm the legal operator, monitored support/privacy contact, privacy request channel, retention schedule, backup expiry, age/target-audience position, and relevant Indian DPDP / other market compliance with qualified counsel.
- Reconcile the Play Console Data safety form with the actual production SDKs, network behavior, hosting/email providers, and data retention.
- Complete `docs/PLAY-STORE-LISTING-DRAFT.md`: final icon, feature graphic, screenshots from the final app on real devices, support contact, app access instructions, content rating, ads declaration, and account deletion details.
- Verify package ID `com.secureid.mobile`, release version, version code, signing identity, and target API requirements. Google Play requires new apps and app updates submitted from 31 August 2026 to target Android 16 / API 36 or higher. Expo SDK 54 (used by this app) targets API 36 by default; verify the final generated AAB manifest before submission.
- If the Play developer account is a personal account created after 13 November 2023, plan for a closed test with at least 12 testers continuously opted in for the preceding 14 days before applying for production access. Confirm the exact requirement and eligibility shown in Play Console for the account.
- Test a clean install and upgrade from the current preview APK on real Android devices. Exercise login, email MFA, biometric lock/unlock, app background/foreground, Android Back handling, vault upload/download/delete, share creation/expiry/revocation, and session revocation.
- Run an independent security/privacy review before onboarding real users. The private backup-vault workflow's 2026-12-14 run #39 successfully restored the actual encrypted off-platform artifact into isolated temporary storage and verified SQLite integrity and document mapping checks. The source artifact contained zero active document records and zero blobs, so real user-document recovery remains unproven. PR #261 separately verifies synthetic AES-256-GCM document restoration/decryption with the application's actual helper and rejection of tampered ciphertext. Do not treat these synthetic tests as proof that a real user document can be recovered.

## Expo SDK maintenance status

The Android app currently uses Expo SDK 54 with React Native 0.81. Expo SDK 54 targets Android 16 / API 36, which meets Google Play's current API 36 submission requirement. Expo's SDK 57 release notes stated that SDK 54 would receive critical fixes until the next SDK release around September/October 2026; SDK 58 is now the latest SDK as of 30 October 2026. Treat SDK 54 as at/past its maintenance window.

Do not silently upgrade the release candidate: the app has been tested on a physical Android device with SDK 54. Plan a separate, incremental SDK migration (55 → 56 → 57 → 58), run native type checks and EAS builds, and repeat physical-device tests before relying on the newer SDK for long-term maintenance.

References:
- Expo SDK 54 release notes: https://expo.dev/changelog/sdk-54
- Expo SDK 57 maintenance-window note: https://expo.dev/changelog/sdk-57
- Expo SDK upgrade guide: https://docs.expo.dev/workflow/upgrading-expo-sdk-walkthrough/
- Google Play target API requirement: https://developer.android.com/google/play/requirements/target-sdk

## Infrastructure constraints

The current backend is a single-instance SQLite deployment on persistent Railway storage. Do not horizontally scale it until migrating to managed PostgreSQL and shared/distributed rate limiting. Monitor database capacity, disk usage, backup success, email delivery, HTTP 5xx, and restore readiness.

## Product claims

Do not claim government verification, PAN/Aadhaar authenticity checks, end-to-end encryption, or certification unless the corresponding authorized integration and independent evidence exist. The current app provides document storage/sharing and account security controls.
