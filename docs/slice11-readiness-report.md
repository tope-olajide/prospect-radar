> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Slice 11 readiness and rehearsal report

Status: **prepared and locally rehearsed; production cutover not executed**. Production still runs on SQLite. No production write freeze, production ETL, production migration, production admin activation, public signup activation or live provider activation has been performed. No secret values appear in this report.

## Local rehearsal environment

- Disposable PostgreSQL 16 on `127.0.0.1:55433`; staging database `pr_slice11_rehearsal`; restored-clone database `pr_slice11_restored`.
- Two roles: operator/migration role and least-privilege `pr_runtime` role. The runtime connected locally as `pr_runtime` to `pr_slice11_rehearsal` on `127.0.0.1:55433` (local trust auth, no password in any file); migration/owner tooling used the local postgres role.
- Local staging app served at `http://localhost:3100` (local rehearsal URL only; production URL pending deployment decision). The local server used `POSTGRES_STAGING_ENABLED=true`, signup off, admin off for the Slice 11 smoke run, discovery/scheduled discovery off, and worker off (health therefore reported `degraded` with app/database `ok`, worker `disabled`, queue `unverified`).

## Evidence observed on 2026-12-31 (local)

| Check | Result |
|---|---|
| Fresh migrations 0001-0015 | Applied to the rehearsal database and test schemas; migration test count updated to 15. |
| Runtime-role grants/check | `neon-runtime-role-grants.sql` + `neon-runtime-role-check.sql`: 0 missing rows, 0 extra rows, protected migration/alias/schema checks all false. |
| Production readiness (safe env) | `ready: true` for the safe cutover configuration (signup off, admin off, worker on, distinct runtime/migration URLs, alert recipient set). |
| Production readiness (unsafe env) | Signup on + worker off returned `ready: false` with blocking checks. |
| ETL dry-run verifier | `postgres:verify-etl` returned `dryRun: true`, `verified: true`; Batch 2A and 2B source/target counts matched across workspace, owner, profile, facts, tracks, evidence, opportunities, documents, packets, jobs, runs, outbox and supporting tables; Batch 2B evidence links `linked: 0, alreadyLinked: 1, unresolved: 0`. (Synthetic paired snapshot; no customer data.) |
| Existing-owner sign-in + signup off | `postgres:production-smoke -- --job-tick` against the local staging server returned `ok: true`: health passed, signup endpoint 404, unauthenticated workspace 401, two bootstrapped owners signed in, A/B workspace IDs differed, forged `workspaceId` returned 422, feature flags visible, explicit job tick completed empty. |
| Rollback compatibility rehearsal | `postgres:rollback-rehearsal` with the least-privilege runtime role returned `compatible: true`, schema version `0015`, no missing tables/columns/privileges. Uses schema probes because the runtime role cannot read `postgres_migrations`. |
| Restore drill | Restored clone `pr_slice11_restored` from the rehearsal database with post-snapshot marker workspace `5f154d7f-09ea-44e4-b914-ac76a261591a`; report `verified: true`, schema `0015`, marker present, recovery point `2026-12-31T10:49:02.238Z`, marker/write timestamp `2026-12-31T10:49:00.238Z`, recovery lag 2s, last source write `2026-12-31T10:51:02.238Z`, data-loss window 120s, RLS-bypass available, issues `[]`. |
| Slice 10 admin boundary (local) | Admin HTTP boundary integration suite (10 tests across module + real HTTP route tests, including CSRF/throttling/suspension isolation) passed; env-gated `postgres-stage-admin.spec.ts` browser journey passed on `http://localhost:3100` with admin enabled and operator bootstrapped (sign-in, aggregate overview, rejected wrong confirmation, quota adjustment audited, sign-out). Admin was disabled for the Slice 11 smoke run and remains off in production. |
| Full test suites | `npm test` (without `TEST_DATABASE_URL`): 84 files passed, 21 skipped; 402 tests passed, 107 skipped. Full PostgreSQL integration sweep with `TEST_DATABASE_URL`: 16 files, 85 tests passed. |
| Type/build | `npm run typecheck` and `npm run build` passed with `/admin`, `/admin/login` and `/api/health` routes present. |

## Approvals still required before production cutover

Recorded in the [operator checklist](slice11-operator-checklist.md): Neon production branch/region/plan/retention, maintenance window/write freeze, named cutover operator and rollback authority, RPO/RTO targets, public feature list, production admin activation decision (D8/D11), alert recipient/on-call owner, public signup approval (separate after cutover), live provider approvals and credentials, SQLite snapshot retention/destruction owner, and target runtime/Fly organization. Exact production URL is not assigned in this repository.

## Provider status (all disabled unless separately approved)

| Area | Status |
|---|---|
| Public signup | **Disabled**; 404 confirmed in local smoke; requires separate post-cutover approval. |
| Platform admin in production | **Disabled** by default; staging-only enablement and separate [break-glass recovery](platform-admin-break-glass.md) documented. |
| Box live OAuth/content | **Unverified**; no live credentials/authorized app in this environment; staging tests used a deterministic provider double. |
| Gemini live processing | **Unverified**; no live credentials/cap approval; staging tests used a deterministic test double with zero live calls. |
| Resend live email | **Unverified**; no approved live sender/domain/credentials; staging tests used labelled mocked delivery. |
| SQLite runtime removal | **Deferred** until the approved retention/compatibility window and reconciliation. |

## Rollback and recovery boundaries

- Before the first production Postgres write, rollback is redeploying the previous app against the frozen SQLite snapshot.
- After the first production Postgres write, preserve Postgres: use schema-compatible app rollback or verified PITR restore into a new branch and report the actual recovery point/data-loss window. Do not restore a stale SQLite snapshot as a shortcut.
- No production activation flags were enabled and no credentials were printed or written during rehearsal.
