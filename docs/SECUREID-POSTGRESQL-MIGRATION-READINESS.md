# SecureID PostgreSQL migration readiness

**Status:** implementation in progress on the consolidated `postgresql-migration` branch / draft PR #369. SQLite remains the production database. This document does not authorize provisioning PostgreSQL, changing Railway resources, copying production data, or switching application traffic.

## Current architecture confirmed in source

- The server imports a synchronous `DatabaseSync`-backed SQLite database from `server/database.js`.
- Application routes and feature modules issue SQLite-specific SQL directly through the shared database object (`prepare`, `exec`, `INSERT OR REPLACE`, `INSERT OR IGNORE`, `ON CONFLICT`, `sqlite_master`, and SQLite PRAGMAs).
- `npm run db:preflight` runs `scripts/sqlite-postgres-preflight.mjs`. It opens the configured SQLite file read-only, checks integrity and foreign keys, inventories tables/columns/indexes/views/triggers, counts rows, identifies dependency order/cycles, and reports SQLite-specific schema features. It now also attaches conservative PostgreSQL type suggestions to each column, records aggregate SQLite runtime storage-class counts (for example, integer/text/real/blob/null), and flags mixed storage classes for manual review. It intentionally does not export row values.
- Existing production persistence is SQLite on the Railway `/data` volume. The app is not PostgreSQL-ready merely because a preflight script exists.

## Migration decision

Do not replace `DatabaseSync` with a PostgreSQL client as a one-step edit. The current synchronous SQL API is used broadly across route handlers and feature modules. A safe transition requires an explicit persistence boundary and staged compatibility work, not a connection-string change.

## Implemented migration groundwork

- `scripts/postgres-schema-mapping.mjs` maps common SQLite declared-type affinities to conservative PostgreSQL type suggestions.
- The read-only preflight includes the suggested type, confidence, review note, and aggregate observed storage-class counts for each column; the summary reports columns requiring manual review and columns containing mixed non-NULL storage classes.
- These suggestions are inventory metadata only. They are not PostgreSQL DDL, do not validate the stored values, and must not be used as an automatic migration.
- Tests cover common affinities, ambiguous declarations, mixed runtime storage classes, and the no-row-values privacy guarantee. Runtime test execution is still required in the repository CI/local environment.

## Repository boundaries implemented on the consolidated branch

- Session lifecycle/authentication lookups are routed through `server/repositories/session-repository.js`; the current adapter still executes synchronous SQLite calls behind an async contract.
- Rate-limit accounting is routed through `server/repositories/rate-limit-repository.js`, with atomic SQLite UPSERT window accounting and a native PostgreSQL atomic UPSERT adapter; mocked contract tests cover limit enforcement and window rollover.
- Account-security reads and privacy-setting writes are routed through `server/repositories/account-security-repository.js` for account summary, dashboard, notifications, auth monitoring, and privacy preferences. Focused contract tests cover account scoping, notification ownership, settings upsert, and monitoring queries.
- Login/MFA failure recording, lockout lookup, and lockout clearing are routed through `server/repositories/auth-lockout-repository.js`. The SQLite adapter wraps failed-attempt insertion and lockout counter update in one `BEGIN IMMEDIATE` transaction. A native PostgreSQL adapter serializes each identity with a transaction-scoped advisory lock, locks existing state rows, and commits the failed-attempt record and counter update atomically; mocked tests cover threshold enforcement, window reset, clearing, and rollback.
- Login account lookup, suspension checks, email-verification state reads, and configured owner-role updates are routed through `server/repositories/user-account-repository.js`. Email-verification token consumption is now transactional and one-time; tests cover case-insensitive lookup, account scoping, token expiry/replay rejection, and verified-state creation.
- Student lifecycle domain operations are routed through `server/repositories/student-lifecycle-repository.js`: tenant-scoped active-student lookup, guardian CRUD, status-history reads, and atomic guardian-plus-audit writes. The SQLite adapter is behind an async contract; schema bootstrap remains SQLite-specific.
- Native asynchronous PostgreSQL adapters are implemented for student lifecycle and session persistence against an injected `pg`-compatible pool. The session adapter covers create/authentication lookup, activity updates, per-user listing, and scoped/expiry revocation using parameterized queries; the student adapter preserves guardian/audit transactions. Neither adapter is wired into the live server and no PostgreSQL pool/driver is provisioned.
- Versioned PostgreSQL migration `server/migrations/postgresql/0001_student_lifecycle.sql` defines the student guardian, status-history, and lifecycle-audit tables/indexes. It assumes the prerequisite `institutions`, `users`, and `institution_memberships` tables already exist. Migration `0002_sessions.sql` defines sessions and user/expiry indexes and assumes `users(id)` exists. Migration `0003_rate_limits_and_auth_lockouts.sql` defines rate-limit buckets, failed-auth-attempt history, and lockout state.
- These are transitional repository boundaries, not proof of non-blocking database I/O. Other server routes and feature modules still use the shared SQLite API directly; the call-site inventory remains the source of truth for remaining work.

## Required implementation phases

### Phase 0 — establish a reproducible baseline (read-only)

1. Pin the exact source commit and application release being assessed.
2. Run `npm run db:preflight -- --database <read-only-copy-of-production-db> --format json` against an isolated copy, never the live database file.
3. Retain the JSON report as a restricted operational artifact. It contains schema metadata and table counts; do not publish it publicly.
4. Record integrity status, foreign-key violations, table/row/index counts, views, triggers, cyclic dependencies, SQLite-specific features and file size.
5. Capture a verified encrypted backup and perform an isolated restore before any migration rehearsal. A successful SQLite integrity check alone does not prove encrypted document blobs can be recovered.

**Exit criteria:** integrity passes, no unexplained foreign-key violations, backup artifact is verified, and an isolated restore has been recorded. A restore with zero active documents must be marked as not exercising document recovery.

### Phase 1 — persistence boundary (code change)

1. Inventory every database call and classify it as read, write, transaction, migration, or SQLite-only behavior.
2. Define domain-level repository interfaces for accounts/sessions, institutions/memberships, student/staff records, admissions/fees, documents/metadata, audit events, and operational jobs.
3. Keep current SQLite behavior as the default adapter. Add contract tests that run against the SQLite adapter before introducing a second adapter.
4. Move transaction ownership into repository operations; preserve atomicity for multi-row workflows such as enrollment, fee assessment, role changes, and document metadata.
5. Replace direct `sqlite_master` introspection and PRAGMA assumptions with adapter capabilities and explicit migrations.
6. Do not use a fake synchronous PostgreSQL adapter. PostgreSQL I/O is asynchronous and must be awaited through the call graph.

**Exit criteria:** route and feature modules no longer depend directly on SQLite-specific APIs for the first migrated domain; existing SQLite behavior and authorization boundaries remain unchanged.

### Phase 2 — PostgreSQL schema and adapter (non-production)

1. Select and pin a PostgreSQL driver and migration tool only after checking current Node runtime compatibility and repository dependency policy.
2. Write explicit, versioned PostgreSQL migrations. Map SQLite `INTEGER` timestamps consistently, `AUTOINCREMENT` identifiers, `NOCASE` comparisons, partial indexes, triggers, views, check constraints, and foreign-key actions deliberately.
3. Preserve UUID/text identifiers where already used. Do not silently convert identifiers or timestamp units.
4. Use parameterized queries everywhere. Define transaction isolation and retry behavior for unique conflicts and serialization failures.
5. Add PostgreSQL repository contract tests for the migrated domain, including concurrent writes, rollback, uniqueness, foreign-key behavior, and pagination ordering.
6. Keep secrets in Railway variables; never commit database URLs or credentials.

**Exit criteria:** adapter contract tests and domain integration tests pass on an isolated PostgreSQL instance; no production credentials or records are used.

### Phase 3 — rehearsal and parity

1. Restore a copy of a verified backup into an isolated SQLite rehearsal environment.
2. Export/import in dependency order from the preflight report, staging cyclic foreign keys where necessary.
3. Compare per-table row counts, primary-key sets, foreign-key validity, uniqueness constraints, and selected deterministic aggregates.
4. Compare representative domain behavior: login/session revocation, institution scoping, admissions, fee assessment, student lifecycle, audit history, document metadata, and owner-only controls.
5. Validate encrypted document object keys and blob references independently; database parity does not prove blob recovery.
6. Measure migration duration, lock impact, rollback duration, and expected maintenance window.

**Exit criteria:** repeatable import, documented parity, tested rollback, and approved operational runbook.

### Phase 4 — controlled cutover (requires separate explicit approval)

1. Obtain explicit approval for paid PostgreSQL provisioning and any additional Railway resources. No resource is provisioned by this PR.
2. Announce a maintenance window and temporarily stop writes using a reviewed operational procedure.
3. Take and verify a final encrypted backup; run the migration and parity checks.
4. Switch the application only after all gates pass. Keep the original SQLite volume immutable and available for rollback.
5. Monitor errors, latency, connection pool saturation, transaction failures, and data parity. If a gate fails, revert using the tested rollback plan; never improvise a reverse data sync.
6. Do not delete the SQLite volume until a separately approved retention period has elapsed and recovery is demonstrated.

## Non-negotiable safeguards

- SQLite remains the production source of truth until a separately approved cutover.
- No production schema mutation, data export, import, credential rotation, or service provisioning is part of readiness work.
- No student, identity, financial, or document row values belong in preflight logs, CI artifacts, or public PR output.
- Never run a migration against the live Railway volume as a test.
- Keep document encryption keys and database credentials out of source control.
- Preserve existing authorization checks, audit trails, free basic access, and inactive/manual monetization boundaries.
- Do not claim PostgreSQL support until the PostgreSQL adapter, migrations, contract tests, rehearsal, rollback, and production cutover are independently complete.

## Current completion state

| Work item | State |
|---|---|
| Read-only SQLite schema/integrity preflight | Implemented in source |
| Conservative SQLite-to-PostgreSQL type suggestion inventory | Implemented in source; suggestions require manual review |
| SQLite schema inventory and dependency ordering | Implemented in source |
| Async session, rate-limit, account-security, user-account, institution-access, and student-lifecycle repository boundaries | Implemented on consolidated draft PR #369; SQLite-backed adapters only |
| PostgreSQL repository adapter | Implemented for student lifecycle, sessions, rate limits, and auth lockouts; not wired to server runtime |
| Versioned PostgreSQL schema migrations | Student-lifecycle, sessions, rate-limit, and auth-lockout migrations added; prerequisite/core schema migrations remain |
| PostgreSQL contract/integration suite | Mocked async adapter contract tests added; live PostgreSQL integration remains pending |
| Isolated production-data migration rehearsal | Not evidenced |
| Tested rollback and cutover runbook | Not evidenced |
| Production database switch | Not performed; SQLite remains live |
