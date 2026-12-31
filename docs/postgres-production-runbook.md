# Production PostgreSQL cutover and recovery runbook (Slice 11)

This runbook prepares and rehearses the production move from SQLite to PostgreSQL. It is **not authorization to cut over**. Do not execute the production steps until the [operator checklist](slice11-operator-checklist.md) decisions are recorded and the target environment is confirmed. Never paste database URLs, provider keys, cookies or passwords into chat, source, tickets or reports.

> **Hosting note (2026-12-31):** Production PostgreSQL is now served from the Fly Sprite `prospect-radar` (`https://prospect-radar-bkwpp.sprites.app`) using the Neon connector and least-privilege runtime roles; the Fly Machine `prospect-radar-prod` is stopped as cold fallback. Migration, ETL, restore-drill and rollback-compatibility procedures below remain the same; keep a single writer at all times. See [sprite-deployment-runbook.md](sprite-deployment-runbook.md).

## 1. Scope and safety gates

- Production write freeze is mandatory before the final snapshot and ETL.
- Public signup stays disabled during cutover and until a separate recorded post-cutover approval.
- Live Box, Gemini and email delivery stay disabled unless each has its own approval and evidence. Missing credentials are reported as **unverified**, not passed.
- Production admin activation is out of scope (D8/D11). Stage-only admin bootstrap/role assignment and the separate [platform admin break-glass recovery](platform-admin-break-glass.md) procedure are documented without enabling production admin.
- Runtime roles are least-privilege; the Neon API key and migration/owner role never enter the app or worker runtime.
- All scripts in this slice print statuses, counts, timestamps and digests only, never row content or credentials.

## 2. Pre-flight checks (staging/rehearsal branch)

1. Apply the full migration history (0001-0015) with the migration role:

   ```powershell
   $env:POSTGRES_STAGING_ENABLED = 'true'
   $env:POSTGRES_STAGING_MIGRATION_URL = '<migration-role-url>'
   npm run postgres:migrate
   ```

2. Run `specs/postgres-saas/neon-runtime-role-grants.sql` and `neon-runtime-role-check.sql` as the owner/migration role. They now include `operations_worker_heartbeats` (SELECT/INSERT/UPDATE for the runtime role) and the Slice 10 admin objects. Confirm no unexpected table grants exist.

3. Validate the planned deployment environment names (values are never printed):

   ```powershell
   npm run postgres:production-readiness
   ```

   Exit code 1 means a blocking check failed (missing URL, runtime URL equal to migration URL, worker disabled, signup/admin enabled during cutover, test doubles on, unapproved live provider, or missing alert recipient). Unapproved providers and missing public-signup approval are reported as non-blocking `unverified`.

4. Rehearse the rollback compatibility check with the runtime role:

   ```powershell
   $env:POSTGRES_STAGING_DATABASE_URL = '<runtime-role-url>'
   npm run postgres:rollback-rehearsal
   ```

   This is a read-only metadata check that the previous app version's tables, columns and SELECT privileges remain and never drops writes. A failure blocks cutover.

### Stage-only platform admin check (Slice 10)

Do not enable the admin boundary in production. For a staging verification only:

```powershell
$env:POSTGRES_STAGING_ENABLED = 'true'
$env:POSTGRES_STAGING_MIGRATION_URL = '<staging-migration-role-url>'
$env:POSTGRES_ADMIN_BOOTSTRAP_EMAIL = '<operator-email>'
$env:POSTGRES_ADMIN_BOOTSTRAP_PASSWORD = '<from-secret-store>'
$env:POSTGRES_ADMIN_BOOTSTRAP_OPERATOR = '<operator-name>'
npm run postgres:bootstrap-admin
```

Role changes use `npm run postgres:assign-admin-role` with an active `platform_owner` actor ID, target ID, role and reason. The runtime role cannot insert admin identities, read the bootstrap table or delete audit rows. Break-glass recovery is in [platform admin break-glass recovery](platform-admin-break-glass.md).

## 3. Freeze, snapshot and ETL

1. Record maintenance window, operator and rollback authority in the change record. Stop writes and outbound jobs (stop the app service and any worker; do not start them until smoke checks pass).
2. Take the final SQLite snapshot with the existing backup utility (`npm run backup -- --db <source> --out <new-timestamped-file>`), verify `integrity_check`, counts and checksum, then store it encrypted and access-controlled. Treat it as read-only.
3. Apply the complete migration history to the production Neon branch (migration role). Confirm migrations applied through `0015`, final schema, roles, forced RLS policies, composite FKs and indexes (the migration test asserts the exact table list including `operations_worker_heartbeats`).
4. Import the frozen snapshot in order: Batch 2A then Batch 2B using the existing import scripts with the migration role (`npm run postgres:import-2a`, `npm run postgres:import-2b`), recording counts, identifier totals and digests.
5. Run the dry-run verifier against both snapshots:

   ```powershell
   npm run postgres:verify-etl -- --source-2a <final-2a.sqlite> --source-2b <final-2b.sqlite>
   ```

   Each importer re-applies the snapshot inside a transaction, compares source/target counts, keys, relationships and digests, then rolls back. Non-zero exit or any mismatch blocks cutover; zero unexplained differences satisfies AC-11.1.

## 4. Switch runtime and smoke checks

1. Set production app/worker values from the checklist: PostgreSQL runtime gate on, least-privilege runtime URL on the app, worker gate on, optional separate worker URL distinct from migration URL, signup/admin off, alert recipient set. Keep migration URL only in operator tooling.
2. Start the app and worker, then verify health:

   ```powershell
   $env:POSTGRES_SMOKE_BASE_URL = 'https://<production-host>'
   npm run postgres:production-smoke -- --job-tick
   ```

   The smoke command uses real HTTP cookie sessions for two existing owners: health, disabled signup (HTTP 404), unauthenticated denial, owner sign-in and workspace access, A/B workspace separation, rejected forged `workspaceId` payload, feature-flag visibility, and an optional explicit tenant-scoped tick. Missing owner credentials or omitting `--job-tick` are reported as `unverified`, not passed; failed checks exit non-zero. Do not print credentials in the record.
3. Configure the uptime/alert monitor against `https://<production-host>/api/health` and assign the alert recipient. Health covers app/database/worker/queue; worker heartbeat staleness (default 90s) and queue backlog (default 900s) are configurable via `HEALTH_WORKER_STALE_SECONDS` and `HEALTH_QUEUE_BACKLOG_SECONDS`.

## 5. Restore drill (PITR into a separate branch)

1. Before the drill, write a marker workspace (or other unique record) in production after the snapshot and record its UUID and timestamp. Do **not** overwrite production for the drill.
2. Record the chosen Neon recovery point (ISO timestamp) and last known source write time. Restore into a **separate branch** using Neon PITR; never restore over production.
3. Verify the restored branch with a dedicated branch role that can bypass RLS for aggregate checks:

   ```powershell
   $env:POSTGRES_RESTORE_DRILL_URL = '<restored-branch-url>'
   npm run postgres:restore-drill -- --marker-workspace <marker-uuid> --recovery-point <ISO> --last-write-at <ISO>
   ```

   The report includes schema version, aggregate table counts, latest restored write timestamp, marker presence/timestamp, recovery lag and the data-loss window (`lastSourceWriteAt - recoveryPoint`). Missing marker, marker after recovery point, unreachable branch or RLS-bypass absence exits non-zero / records an issue. Record observed RPO/RTO against approved targets (AC-11.4). Do not print row content.

## 6. Rollback policy and rehearsal

- **Before the first production Postgres write:** rollback means redeploy the previous app against the frozen SQLite snapshot (old Fly Machine/Sprite path); keep the Postgres branch intact.
- **After the first production Postgres write:** never restore the stale SQLite snapshot as a shortcut. Preserve Postgres, use a schema-compatible app rollback or a verified PITR restore into a new branch, and report the actual recovery point and data loss.
- Return to SQLite only after a separately approved reconciliation of post-cutover writes (AC-11.5).
- Automatic rehearsal: `npm run postgres:rollback-rehearsal` checks previous-slice schema surface and runtime SELECT privileges without dropping writes. A manual rehearsal also deploys the previous app build against the preserved schema and confirms writes remain readable; record the result.

## 7. Public signup and live provider activation (separate approvals)

After cutover, smoke checks and feature review:

1. Record the approved public feature list and separate public signup decision.
2. Only then set `PRODUCTION_PUBLIC_SIGNUP_APPROVED=true` and `POSTGRES_STAGING_SIGNUP_ENABLED=true`, configure the verified Resend sender/domain and auth email adapter (no test adapter), and rerun signup/verification smoke checks.
3. Enable each live provider only with its own recorded approval (`BOX_STAGING_ENABLED` + keyring, `GEMINI_STAGING_ENABLED`/`GEMINI_STAGING_LIVE_ENABLED` + allowed routes/models/caps, Resend live delivery). Report each live check separately; do not claim unverified providers are live. `PRODUCTION_LIVE_PROVIDERS_APPROVED=true` is a readiness gate only, not a provider credential.

## 8. Retention and SQLite removal (deferred)

Keep the SQLite snapshot encrypted/read-only through the approved retention period and completed restore drill. After the approved compatibility/retention window and reconciliation, remove SQLite runtime imports, the production SQLite path, backup scripts and the `better-sqlite3` dependency in a dedicated reviewed change. Until then, Production continues on PostgreSQL while SQLite remains only the frozen historical snapshot.

## 9. Evidence and reporting

Record: commit SHA, dates/timestamps in UTC, operator/approver names, migration result, ETL report counts/digests, smoke check statuses, health/queue statuses, restore branch name, chosen recovery point, observed RPO/RTO/data-loss window, rollback rehearsal result, and provider status (live/unverified/disabled). Never include URLs with credentials, API keys, cookies or row content.
