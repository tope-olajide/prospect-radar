# PostgreSQL production operations runbook

Status: **PostgreSQL-only production runtime**. The SQLite cutover, ETL and rollback steps have been retired. Production stores workspace data only in PostgreSQL, and the application has no SQLite fallback path. Never paste database URLs, provider keys, cookies or passwords into chat, source, tickets or reports.

Hosting: the app and embedded worker run on the Fly Sprite `prospect-radar` at `https://prospect-radar-bkwpp.sprites.app`. See [sprite-deployment-runbook.md](sprite-deployment-runbook.md).

## 1. Safety and isolation

- Back up before schema-changing work. Use the Neon branch/PITR facility; Sprite filesystem checkpoints do not contain PostgreSQL data.
- Apply migrations as the owner/migration role only. The runtime app and worker use separate least-privilege login roles.
- Keep the migration URL out of the app and worker environments.
- Every tenant query runs inside a transaction with tenant context and forced row-level security. Never bypass RLS to deliver customer content, and never derive workspace identity from a client-supplied `workspaceId`.
- Only one app/worker writer should be active against the production database. Check the stopped Fly Machine fallback before starting the Sprite.
- Never print row content, credentials, tokens, connector routes or provider account identifiers while executing a runbook step.

## 2. Required configuration

The URL names keep a `POSTGRES_STAGING_` prefix for deployment compatibility. They do **not** select an engine and there is no global PostgreSQL enable switch.

| Variable | Purpose |
|---|---|
| `POSTGRES_STAGING_MIGRATION_URL` | Migration-owner connection, used only by operator scripts. Not present in app/worker runtime. |
| `POSTGRES_STAGING_DATABASE_URL` | Least-privilege app connection. |
| `POSTGRES_STAGING_WORKER_DATABASE_URL` | Optional separate least-privilege worker connection; may equal the app URL if the role has the required worker privileges. |
| `POSTGRES_STAGING_SIGNUP_ENABLED` | Public customer signup. |
| `POSTGRES_STAGING_ADMIN_ENABLED` | Platform admin boundary. |
| `POSTGRES_STAGING_WORKER_ENABLED` | Embedded job worker. Required for background processing. |
| `POSTGRES_STAGING_DISCOVERY_ENABLED` | Bounded manual discovery. |
| `POSTGRES_STAGING_SCHEDULED_DISCOVERY_ENABLED` | Per-workspace scheduled discovery. |
| `POSTGRES_STAGING_WORKER_POLL_MS` | Worker polling interval. |

Provider consent and budget gates remain separate from these app feature flags. Set the effective values for the current Sprite in its service environment; the source of truth is not a committed `.env` file.

## 3. Deploy a code update

1. Confirm the database branch and migrations needed by the release. Apply the complete migration history with the operator role:

   ```powershell
   $env:POSTGRES_STAGING_MIGRATION_URL = '<migration-owner-url>'
   npm run postgres:migrate
   ```

2. Run `npm run postgres:production-readiness` with the intended deployment environment variables. Resolve blocking failures before starting the app. Missing credentials or unverified optional providers are reported as `unverified`, not as passed.
3. Build and deploy the app to the Sprite, then restart the `http` service. Never upload local `.env*` files, `node_modules`, `.next` or `.git` from the workstation.
4. Check health and run the browser/API smoke checks against the new build:

   ```powershell
   Invoke-WebRequest -Uri 'https://prospect-radar-bkwpp.sprites.app/api/health' -UseBasicParsing
   ```

   A healthy app reports HTTP 200, `runtime: "postgres"`, database `ok`, and worker/queue status consistent with whether the worker is enabled. If the worker is disabled, health can be intentionally degraded while the app and database remain reachable.

5. Verify the canonical routes `/login`, `/workspace`, `/workspace/radar`, `/workspace/preparation`, `/workspace/approvals`, `/workspace/evidence`, `/workspace/jobs`, `/workspace/box`, `/workspace/notifications`, `/workspace/settings` and `/admin/login` as appropriate. Legacy `/stage/*` URLs should redirect to their canonical page, not expose a second API.

## 4. Migration checks and RLS

- Migration tests assert the expected schema, constraints, indexes and forced RLS policy coverage.
- Check runtime grants with the owner role using the repo's runtime-role SQL files. The app role must not have schema-owner, BYPASSRLS or migration privileges.
- A failed migration must stop the deployment. Do not start a partially migrated app and do not reintroduce SQLite as a fallback.
- Worker retention purges use the worker role and are limited to expired auth/retention rows.

## 5. Backup, restore and recovery

1. Keep Neon PITR/backup history configured. The current plan's verified history window has been six hours; choose a plan with a longer window if the recovery requirement exceeds it.
2. For a restore drill, record a marker workspace and timestamp, then restore into a **separate Neon branch** at an explicit recovery point. Never overwrite the production branch for a drill.
3. Verify the restored branch with aggregate checks: schema version, table counts, latest write time, marker presence, and RLS coverage. Do not export row contents.
4. Record observed RPO/RTO, the chosen recovery point and the data-loss window. If the documented target cannot be met, report it rather than claiming recovery.

The optional recovery drill command is:

```powershell
$env:POSTGRES_RESTORE_DRILL_URL = '<restored-branch-url>'
npm run postgres:restore-drill -- --marker-workspace <marker-uuid> --recovery-point <ISO> --last-write-at <ISO>
```

Do not use a Sprite checkpoint or a pre-PostgreSQL SQLite backup to restore current customer data.

## 6. Rollback policy

- There is no SQLite rollback path.
- For an application defect, redeploy a schema-compatible prior application version and keep the PostgreSQL data intact.
- If data must be restored, use a verified PostgreSQL PITR restore into a new branch, then promote it deliberately after reconciling the data-loss window.
- Do not drop or mutate production tables to make an older application accept a newer schema.

## 7. Signup, admin and live providers

- Public signup and platform admin are explicit feature gates, not implicit behavior.
- Admin sessions are separate from customer sessions and require TOTP; bootstrap and role-assignment tooling use operator credentials only.
- Each external provider requires its own credentials, consent and, where applicable, budget/allowlist configuration. A configured credential does not mean the provider is approved or available.
- Verify signup, email verification, login, logout and password recovery after changes to auth or email configuration.

## 8. Evidence and reporting

Record the commit SHA, deployment time, operator, environment, migration set, health status, smoke-check result and any unresolved provider status. Report only checks actually run. Never include credentials, tokens, provider URLs, customer row content or personal data in a report.

## 9. Historical cutover material

The older SQLite-to-PostgreSQL ETL/import scripts, SQLite snapshots and the `POSTGRES_STAGING_ENABLED` runtime switch were removed. Older cutover reports are retained as historical records in `specs/postgres-saas/` and should not be used as current runbooks. The live database may contain data migrated during the original cutover; restoring an old SQLite snapshot would overwrite or ignore later PostgreSQL writes.
