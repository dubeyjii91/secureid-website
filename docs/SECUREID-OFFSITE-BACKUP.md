# SecureID off-site encrypted backup runbook

## Architecture and current status

SecureID keeps its primary encrypted backup on the Railway volume. A separate **private GitHub repository** (dubeyjii91/secureid-backup-vault) provides an additional off-platform copy using GitHub Actions artifacts.

The private vault repository is the **single daily backup scheduler**:

1. The SecureID off-site encrypted backup vault workflow is configured to schedule daily at 09:25 Asia/Kolkata (03:55 UTC) and verifies that its destination repository is private before handling backup data. Observed scheduled run creation times on 13–19 November were approximately 11:05–12:39 UTC; the 2026-12-14 successful run does not by itself prove schedule punctuality has been fixed, so do not promise completion at 09:25.
2. It calls the token-protected Railway backup endpoint (/api/internal/backup/run) to create a fresh AES-256-GCM encrypted on-volume backup. The step retries while Railway wakes or the API becomes ready.
3. It downloads the encrypted backup from /api/internal/backup/download, verifies the SHA-256 against both the backup-trigger response and the download response, validates the filename and size, and requires the creation timestamp to be no older than 30 minutes.
4. It uploads the encrypted backup and a non-secret manifest as a GitHub Actions artifact with 30-day retention.

The public application repository does not run the backup scheduler and is not a backup destination. The same private workflow can be started manually from the vault repository's Actions tab; manual and scheduled runs follow the same trigger, verification, and export path.

The first manual vault run on 2026-11-13 successfully uploaded artifact secureid-encrypted-backup-43358708649 (9,102,329 bytes), containing an encrypted backup and manifest. Its ZIP integrity test passed. That was the initial download-and-upload path before the workflow was changed to create a fresh backup itself; the later verified run below now confirms the updated create-and-export path. Neither artifact upload alone nor that earlier manual run proves an off-site restore.

### Verified self-contained export (2026-11-13)

The updated private-vault workflow completed a full fresh-create → exact-file download → SHA-256 verification → off-site artifact upload run:

- Workflow run: [43364042250](https://github.com/dubeyjii91/secureid-backup-vault/actions/runs/43364042250), completed successfully on the private repository main branch.
- Backup creation response: 2026-11-13T04:13:03.875Z; encrypted artifact filename: `secureid-2026-11-13T04-13-03-768Z.backup.json`.
- Artifact: `secureid-encrypted-backup-43364042250`, artifact ID `14009741525`, ZIP size 9,102,329 bytes; retention expires 2026-12-13T04:13:05Z.
- Extracted encrypted file size: 9,101,719 bytes. Manifest SHA-256: `2854ef019c3186eb581983937f26c902371ba05a279dca080356da148a3fe339`.
- The trigger response SHA-256, download response SHA-256, manifest SHA-256, and locally recomputed SHA-256 of the extracted encrypted file all matched. The ZIP integrity test passed.
- All five operative workflow steps succeeded: private-repository check, fresh encrypted backup creation, exact filename-pinned download, digest/size/freshness validation, and artifact upload.

This was a push-triggered verification run after the workflow change, not a daily scheduled run. Subsequent scheduled executions are recorded separately below.

The Railway on-volume isolated restore drill associated with this 13 November evidence passed SQLite integrity, with 67 tables and 2 restored document blobs. This was an **on-volume** restore drill, not a restore from the GitHub off-site artifact.




### Historical scheduled backup evidence — 2026-11-19

- The last seven scheduled workflow runs (13–19 November) completed successfully.
- Latest run: [44522980025](https://github.com/dubeyjii91/secureid-backup-vault/actions/runs/44522980025), completed at `2026-11-19T12:20:44Z`.
- Encrypted backup: `secureid-2026-11-19T12-20-39-248Z.backup.json`; 3,080,487 bytes; SHA-256 `89325117f76faa27353ffae77ffbf448cc72df8a1383d176628a634e13485452`.
- Private GitHub Actions artifact: `secureid-encrypted-backup-44522980025`, artifact ID `14528981106`; ZIP size 3,081,097 bytes; ZIP SHA-256 `3bbc62a065449f01c2822fc101da03f32b3ff90c40007f3b7ba686cfadb31a85`; expires `2026-12-19T12:20:40Z`.
- Production on-volume restore drill at `2026-11-19T12:21:09Z` passed SQLite integrity and restored 109 tables, but both source and restored backup contained zero active document records and zero document blobs; `documentRestoreVerified=false`.
- **Not yet verified:** restoring the actual off-site GitHub artifact into a disposable isolated environment and decrypting/reading a synthetic document. The latest drill does not prove recovery of a real student document.
- Keep the artifact as a temporary additional copy only. Its 30-day retention, shared Actions quota and workflow-run deletion risk remain.

### Latest off-site restore verification — 2026-12-14

- Private vault workflow run: [49298397823 (run #39)](https://github.com/dubeyjii91/secureid-backup-vault/actions/runs/49298397823), completed successfully.
- The workflow downloaded the encrypted artifact from private GitHub Actions storage, checked the manifest/hash, and posted the exact encrypted bytes to the token-protected Railway restore-drill endpoint.
- Railway decrypted the artifact with its server-held backup key and restored it into isolated temporary database/document paths.
- Result: SQLite `integrity_check = ok`; 126 tables; document record-to-blob mapping checks passed. The source artifact contained zero active document records and zero document blobs; restored document records/blobs were therefore also zero.
- **What this proves:** retrieval of the actual off-site artifact, manifest/hash integrity, authenticated decryption, isolated database restore, SQLite integrity, and empty document-store reconciliation.
- **What it does not prove:** recovery of a real user document. The source artifact contained no active document records or blobs.
- PR #261 separately verifies a synthetic AES-256-GCM document can be restored and decrypted with the application's actual helper, and that tampered ciphertext is rejected. This is synthetic CI evidence, not a real-user recovery result.
- The private vault workflow's artifact retention is 30 days; the separate app-repository backup workflow retains its artifacts for 7 days.

### Historical independent artifact retrieval check — 2026-11-20

- Downloaded the latest scheduled private GitHub Actions artifact `secureid-encrypted-backup-44522980025` (artifact ID `14528981106`) from the private vault repository.
- ZIP integrity test: passed. The archive contains the encrypted backup file (3,080,487 bytes) and `secureid-backup-manifest.txt` (258 bytes).
- Recomputed SHA-256 of the extracted encrypted backup: `89325117f76faa27353ffae77ffbf448cc72df8a1383d176628a634e13485452`; it exactly matches the manifest and the recorded 19 November export evidence.
- This verifies artifact retrieval, archive integrity, and encrypted-file hash consistency. It does **not** decrypt the backup, validate its AES-GCM authentication tag, or prove database/document recovery. The isolated off-site restore and synthetic-document read test remain outstanding.

## Latest off-site restore verification — 2026-12-14

- Private vault workflow run: [49289756155 (attempt 2)](https://github.com/dubeyjii91/secureid-backup-vault/actions/runs/49289756155). The export job and the `verify-offsite-restore` job both completed successfully. Attempt 1 had returned HTTP 404 while the new Railway endpoint was still deploying; attempt 2 ran after deployment completed.
- The workflow downloaded the encrypted artifact back from private GitHub Actions storage, checked the extracted file's SHA-256, filename, and byte count against its manifest, then posted those exact bytes to the token-protected Railway restore-drill endpoint.
- Railway decrypted the artifact with its server-held backup key and restored it into isolated temporary database/document paths. Result: SQLite `integrity_check = ok`; 126 tables; database document records = 0; document blobs = 0; restored document records = 0; restored document blobs = 0; record/blob reconciliation = true.
- **What this proves:** off-site artifact retrieval, manifest/hash integrity, AES-GCM authenticated decryption, isolated database restore, SQLite integrity, and empty document-store reconciliation all passed for this artifact.
- **What it does not prove:** the production snapshot contained no active document records or blobs. Therefore real user-document/blob recovery is still unproven. The synthetic document restore integration test passes in SecureID CI, but it is not a substitute for a non-production end-to-end test using a real encrypted document fixture.
- Application restore endpoint was deployed from SecureID commit `646af667c7ebf34bd0353c90030e7d41412a60b0` (Railway deployment `4f02481b-cd34-47c0-8199-60c1e6fcda0d`, SUCCESS).
- The private vault workflow retains artifacts for 30 days. This is a temporary GitHub Actions artifact, not permanent archival storage. The separate public-app repository workflow `.github/workflows/scheduled-encrypted-backup.yml` is configured for 7 days and is not the private vault's 30-day retention policy.
- Railway HTTP request records show repeated `/api/health/ready` HTTP 200 responses on 2026-12-14 before the documentation-only deployment. The later deployment reached SUCCESS and Railway reported Online 1/1, but no new public GET response was captured after that deployment; do not infer an exact post-deploy HTTP response from the earlier records.

## Security and retention

- The destination repository must remain private. The workflow checks repository visibility and fails closed otherwise.
- The vault repository must contain the Actions secret SECUREID_BACKUP_TRIGGER_TOKEN, matching Railway's BACKUP_TRIGGER_TOKEN.
- BACKUP_ENCRYPTION_KEY remains only in Railway. Never add it to GitHub, the vault repository, workflow logs, or the artifact.
- The trigger and download endpoints require the bearer token. The download endpoint streams only the encrypted AES-256-GCM backup, returns a SHA-256 digest header, and does not reveal a filesystem path or plaintext backup.
- The artifact contains the encrypted backup and a non-secret manifest (filename, byte count, SHA-256, creation time, encryption type).
- Artifact retention is 30 days. Artifacts can expire or be deleted, and GitHub Actions storage quotas can prevent uploads. This is a temporary additional off-site copy, not a permanent archive.
- Maximum transfer size is 400 MiB. Do not raise the cap automatically; review storage and recovery implications first.
- No paid storage provider or paid Railway resource is required by this workflow.

## Restore from a GitHub artifact

Perform recovery only on an isolated machine or disposable environment. Never restore a test artifact over the live production database.

1. In the private secureid-backup-vault repository, open Actions, select a successful run of **SecureID off-site encrypted backup vault**, and download its secureid-encrypted-backup-<run-id> artifact ZIP.
2. Extract the ZIP into a restricted local directory. It contains one secureid-*.backup.json encrypted file and secureid-backup-manifest.txt.
3. Verify the extracted encrypted backup against the manifest's sha256 value (for example, sha256sum secureid-*.backup.json).
4. Obtain the matching base64-encoded 32-byte BACKUP_ENCRYPTION_KEY through the operator's approved secret-recovery process. The key is stored separately in Railway and is not recoverable from GitHub artifacts.
5. Use a clean checkout of the matching SecureID source version. Set BACKUP_ENCRYPTION_KEY, DATABASE_PATH, and DOCUMENT_STORAGE_PATH in the isolated shell environment, with the database and document paths pointing to new, empty locations.
6. Run node scripts/secure-restore.mjs /absolute/path/to/secureid-<timestamp>.backup.json.
7. Verify SQLite with PRAGMA integrity_check, confirm expected tables, and confirm approved test documents can be decrypted/read.
8. Record the artifact run URL, creation time, SHA-256, restore time, integrity result, and operator. Never record the key or personal data in the evidence.

The restore script validates the AES-256-GCM authentication tag and snapshot digest before installing the restored database. Version-2 backups include document blobs. It creates a pre-restore recovery copy if the destination database already exists, but the drill should use new empty destinations.

## Operational monitoring and failure handling

- A vault workflow run is successful only if the private-repository check, fresh backup trigger, trigger-response digest validation, authenticated download, file-size and timestamp checks, both SHA-256 comparisons, and artifact upload all succeed.
- HTTP 401/404 indicates a token or endpoint configuration problem. Do not print or paste the secret to troubleshoot.
- HTTP 413 or a file above 400 MiB means no off-site artifact was stored.
- An upload quota failure means the off-site copy was not stored; the Railway-volume backup remains the confirmed recovery copy until a later successful vault run.
- Run #39 of the private vault workflow completed successfully on 2026-12-14. Continue verifying scheduled cadence and wake-up retry timing; this run alone does not prove that the configured 09:25 Asia/Kolkata schedule is met.
- The actual off-site artifact was restored in isolation in run #39, with SQLite integrity and document mapping checks passing. Because the source artifact had zero active document records and zero blobs, real user-document recovery remains unproven. A separate non-production active-synthetic-document artifact is still required to prove document recovery end-to-end.
- Recheck artifact expiry and retention regularly. Do not treat the 30-day artifact as a permanent backup.
