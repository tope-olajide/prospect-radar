> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Slice 11 operator checklist - production PostgreSQL cutover

Status: **prepared, not executed**. Production still runs on SQLite. No production cutover, public signup activation, production admin activation, or live provider activation has been performed. Slice 11 code, tests, rollback/rehearsal scripts, health checks and runbooks are ready for operator review.

Local rehearsal evidence and remaining approvals are summarized in the [Slice 11 readiness and rehearsal report](slice11-readiness-report.md). Use this list to record decisions and deployment values **by name only**. Never paste secret values into chat, source, logs or reports.

## 1. Decisions to record (owner + timestamp)

| Decision | Needed before | Recorded |
|---|---|---|
| Neon production project/branch, region, plan and backup/PITR retention | schema apply | [ ] |
| Maintenance window and write freeze start/end | final snapshot | [ ] |
| Named cutover operator and rollback authority | first production write | [ ] |
| RPO/RTO targets for restore drill | restore drill | [ ] |
| Public feature list approved for cutover | smoke checks | [ ] |
| Production admin activation decision (D8/D11) | admin is off by default | [ ] |
| Alert recipient/on-call owner for `/api/health` | cutover | [ ] |
| Public signup approval (separate, **after** cutover and feature review) | enabling signup | [ ] |
| Live Box app approval and authorized redirect/credentials | enabling Box | [ ] |
| Gemini spend/model authorization and cap | enabling live Gemini | [ ] |
| Verified Resend sender/domain and webhook secret | enabling email/signup | [ ] |
| SQLite snapshot retention period and destruction owner | post-cutover cleanup | [ ] |
| Target runtime (Fly Sprite vs Fly Machine) and Fly organization | deployment | [ ] |

CEO/PM decisions referenced in the spec remain unresolved unless recorded above. Unapproved providers stay disabled.

## 2. Deployment values and secrets (names only)

| Variable | Scope | Cutover setting |
|---|---|---|
| `POSTGRES_STAGING_ENABLED` | app + worker | `true` (the Postgres runtime gate in current code) |
| `POSTGRES_STAGING_DATABASE_URL` | app | least-privilege runtime role connection URL |
| `POSTGRES_STAGING_MIGRATION_URL` | operator scripts only | migration/owner role; never on the app or worker service |
| `POSTGRES_STAGING_WORKER_DATABASE_URL` | worker (optional) | valid role URL, must differ from migration URL; falls back to runtime URL |
| `POSTGRES_STAGING_WORKER_ENABLED` | app/worker | `true` (required for healthy worker telemetry) |
| `POSTGRES_STAGING_SIGNUP_ENABLED` | app | unset or `false` during cutover |
| `POSTGRES_STAGING_ADMIN_ENABLED` | app | unset or `false` |
| `OPERATIONS_ALERT_RECIPIENT` | alert routing | responsible operator/alert route |
| `HEALTH_WORKER_STALE_SECONDS` | health | optional, default `90` |
| `HEALTH_QUEUE_BACKLOG_SECONDS` | health | optional, default `900` |
| `POSTGRES_STAGING_IMPORT_SOURCE` / `POSTGRES_STAGING_IMPORT_SOURCE_2B` | ETL scripts | read-only final SQLite snapshot paths |
| `PRODUCTION_LIVE_PROVIDERS_APPROVED` | readiness gate | only `true` after live-provider approval |
| `PRODUCTION_PUBLIC_SIGNUP_APPROVED` | readiness gate | only `true` after separate post-cutover approval |
| `BOX_TOKEN_ENCRYPTION_KEYS`, `BOX_TOKEN_ENCRYPTION_ACTIVE_KEY_ID` | app if Box enabled | versioned encryption keyring; never commit/print |
| `PROSPECT_RADAR_RESEND_FROM`, `PROSPECT_RADAR_RESEND_DOMAIN`, `PROSPECT_RADAR_RESEND_API_KEY`, `PROSPECT_RADAR_RESEND_WEBHOOK_SECRET` | app if email enabled | approved sender/domain and secrets |
| `POSTGRES_RESTORE_DRILL_URL` | restore drill only | **restored branch** URL; role must bypass RLS for aggregates; never production app URL |
| `POSTGRES_SMOKE_BASE_URL`, `POSTGRES_SMOKE_A_IDENTIFIER`, `POSTGRES_SMOKE_A_PASSWORD`, `POSTGRES_SMOKE_B_IDENTIFIER`, `POSTGRES_SMOKE_B_PASSWORD` | post-cutover smoke only | two existing owners; operator runs command, never prints values |

Keep test-only flags off in production: `BOX_STAGING_TEST_DOUBLE`, `GEMINI_STAGING_TEST_DOUBLE`, `STAGE_AUTH_EMAIL_ADAPTER=test`. Live Box/Gemini flags (`BOX_STAGING_ENABLED`, `GEMINI_STAGING_LIVE_ENABLED`) are blocked by the readiness check without `PRODUCTION_LIVE_PROVIDERS_APPROVED=true`.

## 3. Operator commands

| Step | Command |
|---|---|
| Pre-flight config check | `npm run postgres:production-readiness` (exit 1 if blocked; never prints values) |
| Apply full migration history | `npm run postgres:migrate` (with `POSTGRES_STAGING_MIGRATION_URL`) |
| Least-privilege role grants/check | run `specs/postgres-saas/neon-runtime-role-grants.sql` then `neon-runtime-role-check.sql` as migration/owner role |
| ETL reconciliation | `npm run postgres:verify-etl -- --source-2a <snapshot> [--source-2b <snapshot>]` |
| Post-cutover HTTP smoke | `npm run postgres:production-smoke` (add `-- --job-tick` only with approval) |
| Restore drill verification | `npm run postgres:restore-drill -- --marker-workspace <uuid> --recovery-point <ISO> [--last-write-at <ISO>]` |
| Rollback compatibility rehearsal | `npm run postgres:rollback-rehearsal` (read-only, runtime role) |
| Stage-only admin bootstrap / role assignment | `npm run postgres:bootstrap-admin` (singleton `POSTGRES_ADMIN_BOOTSTRAP_*` names) and `npm run postgres:assign-admin-role` (`POSTGRES_ADMIN_ACTOR_ID`, `POSTGRES_ADMIN_TARGET_ID`, `POSTGRES_ADMIN_ROLE`, `POSTGRES_ADMIN_ROLE_REASON`); operator-only, never app runtime |
| Break-glass admin recovery | [platform admin break-glass recovery](platform-admin-break-glass.md) (separate incident procedure; no tenant content access) |

## 4. Monitoring coverage

`GET /api/health` returns no-store JSON with `app`, `database`, `worker` and `queue` checks. HTTP 200 for `ok`/`degraded`, HTTP 503 for `unhealthy` (database unavailable or stale/missing worker heartbeat). Worker heartbeat rows contain aggregate counters/timestamps only. Configure the hosted uptime/alert monitor against the production URL and assign the `OPERATIONS_ALERT_RECIPIENT` owner before cutover.

## 5. Explicitly still disabled

- Public signup (`POSTGRES_STAGING_SIGNUP_ENABLED` off; `/api/stage/auth/signup` returns 404).
- Platform admin in production (`POSTGRES_STAGING_ADMIN_ENABLED` off).
- Live Box, Gemini and Resend delivery unless separately approved and evidenced.
- SQLite removal is deferred until the approved retention/compatibility window and restore drill complete.
