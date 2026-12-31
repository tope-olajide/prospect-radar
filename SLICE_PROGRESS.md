# PostgreSQL staging slice progress

Production remains on SQLite. Each entry is local staging evidence, not PM acceptance or production cutover.

## Slice 6 — Independent track settings

**Status:** Implemented and locally verified; awaiting PM acceptance.

**Implemented**
- Tenant-context track repository and confirmation-gated activation were already present from Slice 5; verified and hardened here.
- Track writes now reject unknown/forged ownership fields instead of silently stripping them.
- Added an explicit unique `(workspace_id, type)` constraint.
- Successful track writes advance onboarding step 3 without enqueuing discovery work.
- Added two-customer repository/HTTP tests for distinct settings, pause persistence after sign-in, validation, cross-tenant payload denial and zero job-store writes.
- Extended the authenticated browser journey to cover inline JSON validation and persistence after sign-out/sign-in.

**Verification evidence (2026-12-30, local disposable PostgreSQL 16)**
- `npx vitest run tests/integration/postgres-tracks.test.ts --testTimeout=60000 --hookTimeout=60000` — 4 tests passed.
- `npm run typecheck` — passed.
- `npm run build` — passed.
- `npx playwright test --config playwright.stage.config.ts tests/e2e/postgres-stage-profile-onboarding.spec.ts` — 1 browser journey passed, including the Slice 6 sign-out/sign-in persistence checks.
- Migrations applied: 0001 through 0009.

**Known boundary**
- Scheduling and discovery work remain disabled for this slice.
- External providers were not called.

## Slice 7 — Customer-specific Box authorization and evidence isolation

**Status:** Implemented and locally verified with a provider double; awaiting PM acceptance. Live Box verification: **unverified** (no authorized Box app credentials or user consent in this environment).

**Implemented**
- Added `box_connections`, `box_oauth_states` and `box_folders` with composite workspace constraints and forced RLS; evidence files now require a same-workspace Box connection.
- Added hashed, single-use, expiring OAuth state bound to user, workspace, callback and PKCE verifier.
- Added AES-256-GCM token encryption with AAD context binding, a versioned keyring, active-key rotation and no token exposure in responses.
- Added a real HTTP Box OAuth provider plus deterministic local/test provider double.
- Added owner-only staging routes for connect, callback, folder listing/selection, file import, evidence listing and disconnect. Manual profile/evidence journeys remain independent of Box configuration.
- Enforced a least-privilege OAuth scope allowlist and a per-connection folder allowlist on all reads and imports.
- Updated runtime-role grants and role checks for the new tables and evidence write paths.

**Verification evidence (2026-12-30, local disposable PostgreSQL 16)**
- `npx vitest run tests/integration/box-oauth.test.ts tests/integration/box-isolation.test.ts tests/integration/postgres-rls-isolation.test.ts --testTimeout=60000 --hookTimeout=60000` — 14 tests passed.
- `npm run typecheck` — passed.
- `npm run build` — passed.
- `npx playwright test --config playwright.stage.config.ts tests/e2e/postgres-stage-box.spec.ts` — 1 browser journey passed through connect, folder approval, evidence import, disconnect and token non-disclosure checks.
- Migrations applied: 0001 through 0010.
- The browser journey and failure tests used a deterministic provider double, not live Box.

**Known boundary**
- AC-7.7 remains live-unverified until an operator supplies an authorized Box developer app and completes an approved live check.
- No background Box sync worker exists yet; future workers must reuse the same workspace context and folder checks.

## Slice 8 - Authorized Gemini processing and per-workspace budgets

**Status:** Implemented and locally verified with a deterministic provider double; awaiting PM acceptance. Live Gemini verification: **unverified** (no authorized live credentials or spend approval in this environment; zero live provider calls and zero spend claimed).

**Implemented**
- Added `gemini_consents`, `gemini_budgets` and `gemini_request_results` plus `provider_contribution_refs` mapping in migration 0011, with composite tenant keys, forced RLS and runtime-role grants.
- Added owner-only consent capture/withdrawal keyed to a versioned processing policy, with recheck at request time and append-only decision history.
- Added operator-managed per-workspace budgets (request units, daily/monthly/total, calendar-UTC reset) and transactional reservation, release/settlement, retry idempotency and attribution in the usage ledger.
- Reserved budget capacity with a transaction-scoped advisory lock instead of `FOR UPDATE`, because the runtime role has SELECT-only access to operator-managed budgets; regression tests now apply the least-privilege Gemini grants.
- Added a workspace-scoped sweep that releases expired (`>2 minutes`) reservations as failed with `reservation_expired` and zero actual units before status and new reservations, with ledger reconciliation coverage.
- Added policy/feature gating, provider/route allowlist enforcement, deterministic test double, safe failure mapping and redaction of profile text before the request leaves the platform; disabled flags, live-disabled and allowlist mismatches are proven to make zero `fetch` calls, and provider errors are not echoed with prompt secrets.
- Added owner-only profile extraction panel showing consent, used/remaining budget, blocked/error states and manual-entry fallback without exposing provider secrets; model-assisted extraction stays disabled by default and has no background or scheduled calls.
- Added operator scripts for budget configuration and aggregate usage reporting that contains no prompts or tenant content.
- Updated runtime-role grants/checks for the new tables and the usage-ledger write path, and now populate `provider_contribution_refs` during Batch 2B import without changing the preserved legacy arrays. Migration 0012 repairs prior mappings and reconciles the canonical `source_observation` alias type with legacy `observation` rows.
- Added route-level A/B HTTP tests covering attribution, replay idempotency and exhausted-budget isolation through the real extraction endpoint with the labelled test double.
- Also repaired two pre-existing regression gaps found by the full suite: Batch 2B legacy import now assigns its evidence to a non-usable legacy Box placeholder connection, and migration baseline expectations include migrations 0009-0012.

**Verification evidence (2026-12-31, local disposable PostgreSQL 16)**
- `npx vitest run tests/integration/gemini-consent.test.ts tests/integration/gemini-budget.test.ts tests/integration/gemini-contribution-refs.test.ts tests/integration/postgres-import-2b.test.ts tests/integration/postgres-migrations.test.ts --testTimeout=60000 --hookTimeout=60000` - 5 files, 27 tests passed (includes stale reservation release, route-level A/B HTTP, network-spy zero-fetch and import ref population coverage).
- Full suite: `npm test -- --no-file-parallelism --testTimeout=60000 --hookTimeout=60000` - 97 files, 469 tests passed.
- `npm run typecheck` - passed.
- `npm run build` - passed.
- `npx playwright test --config playwright.stage.config.ts tests/e2e/postgres-stage-gemini.spec.ts` with the provider double - 1 browser journey passed (consent, proposed fact extraction, exhausted-budget block, consent withdrawal, manual entry).
- `npx playwright test --config playwright.stage.config.ts tests/e2e/postgres-stage-profile-onboarding.spec.ts` against a Gemini-disabled server - 1 browser journey passed.
- Operator scripts verified against the migrated staging database: budget set to 1 request/month and usage report returned only aggregate workspace/provider/model/operation/status/request counts and units with no prompts or tenant content.
- Migrations applied: 0001 through 0012.
- The browser journeys and all model tests used a deterministic provider double, not live Gemini.

**Known boundary**
- AC-8.7 remains live-unverified until an operator approves a Gemini route/credentials, confirmed free/paid terms and a measured live cap.
- D4/D9 budget defaults and spend authorization remain pending; no default budget is authorized and the feature remains off unless explicitly configured.
- No background or scheduled model calls exist; manual profile entry remains available when Gemini is unavailable.

## Slice 9 - Tenant-aware scheduling, jobs and notifications

**Status:** Implemented and locally verified with labelled mocked delivery; awaiting PM acceptance. Live Resend/email verification: **unverified** (no approved live provider credentials or sender-domain check; zero live email calls and zero spend claimed). Scheduled discovery remains disabled by default.

**Implemented**
- Added forward migration 0013 with tenant-bound durable job lifecycle columns, owner-membership constraints, worker-only global claim context, workspace schedules, and notification settings/tokens/items/outbox tables with forced RLS and composite tenant keys.
- Replaced the SQLite job lease path in PostgreSQL staging with `FOR UPDATE SKIP LOCKED` claims, configurable worker polling, fenced lease tokens, idempotent completion, bounded retry/backoff, poison-job terminal handling, expired-lease recovery and cancellation.
- Carried verified tenant context from claim through execution, retry and completion; missing, revoked and payload-supplied tenant context or tenant-like payload IDs are rejected.
- Enforced per-workspace schedule consent/settings and execution-time feature flags. Schedules default disabled with no consent and no seeded rows; enabling requires explicit owner consent and creates a future scheduled job; disabling cancels queued scheduled jobs.
- Kept the background worker default-off behind `POSTGRES_STAGING_WORKER_ENABLED`, with manual tenant-scoped worker ticks available for staging demonstration. Worker configuration rejects using the migration URL.
- Enforced verified-address-only delivery, consent and suppression immediately before dispatch, encrypted recipient/payload storage, token hashing, single-use verification, and a generic opt-out token that revokes consent and cancels pending alerts.
- Added a labelled mocked delivery adapter and local test sink; every delivered row records `delivery_mode = 'mocked'`, and provider credentials are neither stored nor logged.
- Added owner-facing staging pages and routes for jobs/schedules, notifications, verification and unsubscribe, plus least-privilege runtime-role grants/checks for all Slice 9 tables.

**Verification evidence (2026-12-31, local disposable PostgreSQL 16)**
- `TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55432/pr_test npm test -- tests/integration/postgres-jobs.test.ts tests/integration/postgres-notifications.test.ts` - 2 files, 15 tests passed (single claim under concurrency, idempotent completion, expired-lease recovery/fencing, A/B isolation, composite constraints, tenant-context rejection, poison/retry exhaustion/cancellation, schedule consent/disable, execution-time flags, worker flag smoke and migration-URL rejection, verified/suppressed/opted-out pre-send checks, mocked delivery, bounded retries, token hashing/RLS, test-email quota and digest freeze).
- Full PostgreSQL integration sweep: `npm test -- <12 postgres-*.test.ts suites>` with `TEST_DATABASE_URL` - 12 files, 71 tests passed.
- Full suite: `npm test` - 82 files passed, 17 skipped; 391 tests passed, 93 skipped.
- `npm run typecheck` - passed.
- `npm run build` - passed.
- `npx playwright test --config playwright.stage.config.ts tests/e2e/postgres-stage-slice9.spec.ts` against a local staging server with `POSTGRES_STAGING_WORKER_ENABLED=false`, `POSTGRES_STAGING_DISCOVERY_ENABLED=false` and `POSTGRES_STAGING_SCHEDULED_DISCOVERY_ENABLED=false` - 1 browser journey passed: owner signup/verification, notification verification job queued, manual worker tick completed from `/stage/jobs`, verification link consumed once, test email queued, manual tick completed, and outbox showed `Mode: mocked` with a `mocked-` delivery reference. The journey used the local mocked sink only; no live provider was called.
- Migrations applied: 0001 through 0013 on a fresh local staging database using the migration role; the runtime role was restricted with `specs/postgres-saas/neon-runtime-role-grants.sql` and used by the staging server.

**Known boundary**
- AC-9.7: live delivery is not implemented or verified; all automated and browser evidence is labelled mocked delivery.
- Scheduled discovery automatic activation requires PM approval and remains off in staging; manual job triggers were used for the demonstration.
- Resend credentials, verified sender domain and bounce/complaint processing remain external prerequisites for a future approved live check.


## Slice 10 - Platform administration and operational controls

**Status:** Implemented in staging; awaiting PM acceptance. Production admin activation remains **out of scope** and requires separate operator approval (D8/D11).

**Implemented**
- Added migration 0014 with separate platform admin identities, immutable singleton bootstrap record, revocable admin sessions, append-only audit, workspace operational controls and aggregate admin metrics with forced RLS. Admin context has no tenant-content policies.
- Added operator-only owner-connection bootstrap and role-assignment commands/scripts (`scripts/postgres-bootstrap-admin.ts`, `scripts/postgres-assign-admin-role.ts`); runtime role has no identity insert/update/delete or bootstrap grants.
- Added isolated `/admin` login and overview UI plus `/api/admin/**` routes with separate `pr_admin_session`/`pr_admin_csrf` cookies, same-origin + CSRF validation, login throttling, password re-authentication and explicit confirmation strings for suspend/reactivate/quota changes.
- Admin overview exposes service flags, aggregate totals, workspace status and approved quota metadata only; no profile/evidence content, impersonation, password viewing or database console.
- Enforced suspension in membership inserts, job enqueue/claim paths, schedule changes and integration writes (Box/Gemini) via database guards; suspended workspace data remains retained and tenant-isolated.
- Added runtime-role grants/checks for Slice 10 tables and admin-context Gemini budget writes; tenant-content grants remain unchanged.
- Added `tests/integration/postgres-admin.test.ts` covering operator bootstrap, audit records, separated sessions, confirmation/re-authentication, suspension job block, aggregate no-content overview, quota audit, operator-only role assignment and two-customer suspension isolation (membership/integration guards while the other workspace stays active).
- Added `tests/integration/postgres-admin-http.test.ts` exercising the real admin route handlers: neutral 404 while disabled, CSRF/same-origin enforcement, customer-session rejection, failed-login non-conversion, throttling with 429/Retry-After, aggregate-only overview/audit, audited actions without client-supplied request IDs, and logout revocation.
- Registered `postgres:bootstrap-admin` and `postgres:assign-admin-role` operator scripts in `package.json`.
- Documented break-glass admin recovery separately in [docs/platform-admin-break-glass.md](docs/platform-admin-break-glass.md) and linked it from the runbook/checklist; no normal request path bypasses RLS.
- Added env-gated admin browser journey `tests/e2e/postgres-stage-admin.spec.ts`.

**Verification evidence (2026-12-31, local disposable PostgreSQL 16)**
- `npx vitest run tests/integration/postgres-admin.test.ts tests/integration/postgres-admin-http.test.ts --testTimeout=60000 --hookTimeout=60000` - 2 files, 10 tests passed.
- `npx playwright test --config playwright.stage.config.ts tests/e2e/postgres-stage-admin.spec.ts` against local staging `http://localhost:3100` with `POSTGRES_STAGING_ADMIN_ENABLED=true` and operator-only bootstrap - 1 browser journey passed: admin sign-in, aggregate overview, rejected wrong confirmation, audited quota adjustment, sign-out. The browser run also caught and fixed an action-route schema bug where the UI omitted a client-supplied request ID.
- `npm run typecheck` - passed.
- `npm run build` - passed (includes `/admin`, `/admin/login`, `/api/admin/**` and `/api/health`).
- Runtime-role grants/check returned 0 missing/extra rows and protected admin history checks false.

**Known boundary**
- D8 policy decisions (MFA, support access, retention, approved bootstrap identity) remain formally pending PM approval; staging safeguards are implemented without claiming production readiness.
- Production admin activation remains off and out of scope; no production admin account, password or activation flag exists in this repository or was enabled during rehearsal.
- Break-glass recovery is an owner-connection incident procedure documented separately; direct owner SQL steps are recorded in the incident/change log, not the in-app audit table.

## Slice 11 - Production PostgreSQL deployment, recovery and controlled cutover

**Status:** Implemented and locally rehearsed against disposable PostgreSQL 16; awaiting PM acceptance and operator approvals. **Production cutover has not been executed** and production still runs on SQLite. No production admin, public signup, live provider or SQLite removal was activated.

**Implemented**
- Added migration 0015 with `operations_worker_heartbeats` (aggregate counters/timestamps only), forced RLS and runtime-role grants/checks.
- Added `GET /api/health` covering app, database, worker heartbeat freshness and queue freshness; returns 200 for `ok`/`degraded` and 503 for `unhealthy` with no-store headers. SQLite fallback deliberately reports degraded/unverified.
- Added production readiness gate (`postgres:production-readiness`) validating runtime/migration URL separation, worker/signup/admin flags, alert recipient, live-provider and public-signup approval flags, and test-double absence without printing values.
- Added ETL reconciliation verifier (`postgres:verify-etl`) for Batch 2A/2B counts, keys, relationships, digests and evidence links in a rolled-back dry run.
- Added restore drill verifier (`postgres:restore-drill`) comparing a restored branch against a post-snapshot marker, schema version, recovery point, last source write and data-loss window.
- Added rollback compatibility rehearsal (`postgres:rollback-rehearsal`) using least-privilege runtime role and schema probes (runtime cannot read `postgres_migrations`).
- Added real HTTP post-cutover smoke command (`postgres:production-smoke`) for health, disabled signup, unauthenticated denial, two existing-owner sign-ins, A/B separation, forged workspace payload denial, feature flags and optional explicit job tick.
- Added the cutover runbook, operator checklist, break-glass procedure and final readiness/rehearsal report ([docs/slice11-readiness-report.md](docs/slice11-readiness-report.md)); README links updated. No secrets in docs/reports.

**Verification evidence (2026-12-31, local disposable PostgreSQL 16)**
- Fresh local role validation on `pr_slice11_rehearsal` with migrations 0001-0015: runtime grants/check returned 0 missing rows, 0 extra rows and `f|f|f|f|f` protected checks.
- ETL rehearsal with synthetic paired snapshot: clean 2A then 2B imports succeeded; `postgres:verify-etl` returned `{dryRun:true, verified:true}` with matching source/target counts for both batches and `{linked:0, alreadyLinked:1, unresolved:0}` evidence links.
- Production readiness: safe env `ready:true`; signup-on/worker-off env `ready:false` with blocking checks.
- Two owners bootstrapped locally; local staging server on `http://localhost:3100` with PostgreSQL runtime and worker disabled returned `GET /api/health` HTTP 200 `{"status":"degraded","runtime":"postgres",...}`.
- `npm run postgres:production-smoke -- --job-tick` against `http://localhost:3100` passed all checks: health, signup 404, unauthenticated 401, both owner sign-ins, A/B separation, forged workspaceId 422, feature flags and empty explicit job tick.
- Rollback rehearsal with runtime role returned `compatible:true`, schemaVersion `0015`, no missing tables/columns/privileges.
- Restore drill on cloned database `pr_slice11_restored`: marker workspace `[redacted-id]` created `2026-12-31T10:49:00.238Z`, recovery point `2026-12-31T10:49:02.238Z`, last source write `2026-12-31T10:51:02.238Z`; report `verified:true`, schemaVersion `0015`, recoveryLagSeconds 2, dataLossWindowSeconds 120, rlsBypassAvailable true, issues `[]`.
- Full suite: `npm test -- --no-file-parallelism --testTimeout=60000 --hookTimeout=60000` - 84 files passed, 21 skipped; 402 tests passed, 107 skipped.
- Full PostgreSQL integration sweep (`TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55433/postgres`): 16 files, 85 tests passed (includes operations health, ETL verifier, readiness, migrations including 15-migration baseline and concurrent migrations, admin HTTP/module suites, jobs, notifications, RLS, providers).
- Rollback probes were made search_path-relative so the same check works in isolated schemas and the runtime role; isolated rollback test and runtime-role rehearsal both passed.
- `npm run typecheck` and `npm run build` passed.

**Known boundary / approvals still pending**
- Production cutover, write freeze, final SQLite snapshot, production ETL/import, production roles/secrets, Neon PITR restore, production monitoring hookup, public signup activation, live provider activation and SQLite removal are **blocked on operator decisions/credentials**: Neon production branch/region/plan/retention, maintenance window and rollback authority, RPO/RTO targets, public feature list, alert recipient/on-call owner, retention/destruction owner, target runtime/Fly organization, and D8/D11 admin decisions.
- Live Box, Gemini and Resend verification remains **unverified**; all local evidence used synthetic snapshots and disabled or deterministic provider doubles. Zero live provider calls and zero spend are claimed.
- Production URL is not assigned in this repository; exact deployment URL/health monitor assignment must be recorded by the operator at cutover.
- SQLite runtime path remains until the approved compatibility/retention window; production still runs on SQLite.

## Production deployment complete - Fly.io Personal Organization + Neon (2026-12-31)

**Status:** **LIVE**. The PostgreSQL customer experience now serves the main public HTTPS URL **https://prospect-radar-prod.fly.dev**. This supersedes the earlier "cutover not executed / production still on SQLite" notes above for the production deployment. No SQLite data was migrated; the legacy SQLite runtime is blocked by the production route gate.

**Live target**
- Fly app `prospect-radar-prod`, organization `personal` (Personal Organization, billing Current, card on file, Free plan), region `lhr`, one `shared-cpu-1x` 1 GB Machine (`85e352b42e5128`), shared IPv4 + dedicated IPv6.
- Neon project `prospect-radar-production` (`shy-cloud-47567498`), PostgreSQL 18.7, region `aws-eu-west-2` (London), branch `br-rapid-water-bj8lu434`; created fresh through the Vercel Neon marketplace integration (unrelated `fauxshield` project untouched).
- Roles: `neondb_owner` (migration/operator only, local `.env.production.local` only), `pr_app` (web runtime), `pr_worker` (embedded worker), both non-superuser/non-createdb/non-createrole/non-inherit/non-replication/non-bypassrls. Grants/check result: 0 missing, 0 extra, all protected checks false.
- Migrations `0001`-`0015` applied. First customer workspace "Prospect Radar" provisioned for the operator's account; password stored only in local git-ignored `.env.production.local` (`POSTGRES_STAGING_BOOTSTRAP_PASSWORD`).
- Fixed `bootstrapStagingOwner` to create the workspace `profiles` and `onboarding_state` rows (matching normal registration), backfilled the first owner's workspace, and added an integration assertion.
- Fly secrets deployed (names only): `POSTGRES_STAGING_DATABASE_URL`, `POSTGRES_STAGING_WORKER_DATABASE_URL`, `OPERATIONS_ALERT_RECIPIENT`, `PROSPECT_RADAR_APP_URL`, `NOTIFICATION_ENCRYPTION_KEY`. Migration URL is not on Fly.
- `.dockerignore` no longer excludes `tests` so the remote build can typecheck scripts that import the legacy fixture; runtime image still copies only app/runtime paths.

**Production verification evidence (2026-12-31)**
- `GET /api/health` -> 200, `runtime: "postgres"`, app/database/worker/queue all `ok`; HTTP -> HTTPS redirect 301.
- `/` and `/login` 200; `/workspace` -> 307 `/stage/workspace`; `/stage/workspace`, `/stage/profile`, `/stage/records`, `/stage/notifications`, `/stage/box` 200.
- Legacy `/overview` and `/api/auth/login` -> 404; `/admin` -> 404; `/stage/signup` shows "Registration is disabled"; `POST /api/stage/auth/signup` -> 404; unauthenticated workspace API -> 401.
- Owner sign-in succeeded; workspace API matched bootstrapped workspace; profile API/page loaded; feature flags `workerEnabled=true`, `discoveryEnabled=false`, `scheduledDiscoveryEnabled=false`; job tick HTTP 200 `outcome=empty`; forged workspaceId -> 422; logout -> 200 and session revoked -> 401.
- Two-owner production smoke (`postgres:production-smoke --job-tick`) passed all checks including A/B workspace separation and cross-tenant denial. Temporary second owner/workspace was deleted afterward (verified 0 remaining).
- `npm run typecheck` passed; focused unit tests (production-routing, production-readiness) 10 passed; local PostgreSQL auth integration file skipped in this run because no local test DB URL was configured. The bootstrap scaffold fix was exercised live with the temporary second owner.
- Zero live Box/Gemini/Tavily/Resend calls and zero live provider spend claimed; all those capabilities remain disabled/unverified.

**Still disabled (require separate approval)**
- Public signup, platform admin, live Box integration, Gemini processing, Tavily/discovery and Resend email delivery.
- Old Sprite fallback `https://prospect-radar-bkwpp.sprites.app` and old suspended app `prospect-radar-olajide` (`temitope-olajide-930`) + volume `vol_4qoyw36e228xwgwr` remain untouched/preserved.

**Docs:** full handover, testing checklist, costs, ops/rollback commands in [docs/fly-production-deployment.md](docs/fly-production-deployment.md).

## Platform admin MFA live; direct Gemini transport and PostgreSQL Tavily discovery implemented (2026-12-31)

**Status:** Platform admin boundary is **LIVE** with enforced TOTP MFA on `https://prospect-radar-prod.fly.dev/admin/login`; public signup, Resend delivery, Gemini, Tavily discovery and Box remain **disabled/unverified** pending credentials and budget/operator decisions.

**Implemented**
- Platform admin TOTP MFA (migration `0016_slice12_admin_mfa.sql`): encrypted TOTP secrets, single-use TOTP steps, single-use hashed recovery codes, MFA enrollment script `scripts/postgres-enroll-admin-mfa.ts`, admin login form/API requiring password + MFA, audit-logged `admin.mfa_enrolled` and `admin.signed_in` events. Runtime grants SELECT/INSERT/UPDATE, no DELETE.
- Direct Gemini transport (`src/integrations/gemini/index.ts`, `src/modules/gemini/runtime.ts`): uses `GEMINI_API_KEY` as `x-goog-api-key` against `GEMINI_API_BASE_URL` (default `https://generativelanguage.googleapis.com`) instead of the unreachable Sprite connector gateway; route/model allowlists and staging flags still gate calls.
- Real PostgreSQL Tavily discovery (`src/modules/discovery/postgres.ts`, wired in `src/modules/jobs/postgres-worker.ts`): key + mandatory per-workspace daily/monthly caps, bounded queries/results, usage-ledger reservations/settlement, opportunity/observation/track persistence, budget-exhaustion completion and scheduled next-run enqueue. Least-privilege grants/check SQL updated: `opportunities`/`opportunity_tracks` SELECT/INSERT/UPDATE; `source_observations` SELECT/INSERT only; no discovery-table DELETE.
- Readiness gate now blocks discovery flags unless `TAVILY_API_KEY` and positive `TAVILY_DAILY_REQUEST_CAP`/`TAVILY_MONTHLY_REQUEST_CAP` are set, and treats Tavily discovery as a live provider requiring `PRODUCTION_LIVE_PROVIDERS_APPROVED=true`.
- Production bootstrap: the operator's account as platform owner with MFA enrolled; credentials/MFA material only in local git-ignored files.

**Verification evidence (2026-12-31)**
- Live admin checks passed: `/admin/login` -> 200 MFA field; unauthenticated `/admin` -> 307; wrong MFA -> 401; valid TOTP -> 200 `platform_owner`; `/api/admin/overview` -> 200 (`adminBoundary=enabled`, `signup=disabled`); audit log shows bootstrap/MFA/sign-in events; logout revokes session; leftover admin sessions revoked.
- Local checks: `npm run typecheck` passed; `gemini-direct-transport.test.ts` (3) and `production-readiness.test.ts` (7) passed; PostgreSQL integration suites `postgres-discovery.test.ts` (6), `postgres-jobs.test.ts` and `postgres-migrations.test.ts` (16) passed against local disposable PostgreSQL 16.
- Production discovery grants applied and verified for both `pr_app` and `pr_worker`: 0 missing, 0 extra, all protected checks false; discovery tables show only the intended privileges (no `DELETE`; observations have no `UPDATE`).
- Production image `registry.fly.io/prospect-radar-prod:deployment-01MB642D9JXEYEGFJDFP66W1C4` deployed; `GET /api/health` -> 200 with app/database/worker/queue `ok`; `/admin/login` -> 200; discovery flags remain off.

**Still disabled / blocked**
- Public signup + Resend delivery: needs `RESEND_API_KEY` in Fly secrets (sender/domain env `no-reply@theatomicshift.com` / `theatomicshift.com`); no live email sent yet.
- Gemini live: needs `GEMINI_API_KEY`, model/route allowlist env, `GEMINI_STAGING_ENABLED=true`, `GEMINI_STAGING_LIVE_ENABLED=true`, `PRODUCTION_LIVE_PROVIDERS_APPROVED=true` and per-workspace budget caps.
- Tavily discovery: needs `TAVILY_API_KEY`, agreed daily/monthly caps and schedule frequency/interval, approval env, then enable discovery flags.
- Box: needs Box OAuth app credentials, token encryption keyring, redirect URI `https://prospect-radar-prod.fly.dev/api/stage/box/callback`, scopes and approval.
- Support-access and retention settings still need operator approval.
- All changes remain uncommitted on `main` (last commit `ab374da`); never commit `.env.production.local` or `.env.admin-mfa.local.json`.



## Fly Sprite live with PostgreSQL and real Sprites connectors (2026-12-31)

**Status:** **LIVE**. The PostgreSQL customer and admin experience, public signup, password recovery, Resend auth email, Box workspace evidence import, Tavily manual/scheduled discovery and the embedded worker are now served from the Fly Sprite **https://prospect-radar-bkwpp.sprites.app** (`prospect-radar`, Fly Personal organization, `http` service on port 3000). The previous Fly Machine (`prospect-radar-prod`) is **stopped** and retained as cold fallback so only one writer uses production PostgreSQL. Earlier "disabled/unverified" notes above describe the Fly Machine deployment and are superseded for the Sprite.

**Implemented**
- Sprite connector transport (`src/integrations/sprite-connectors.ts`) enabled by `PROSPECT_RADAR_SPRITE_CONNECTORS_ENABLED=true`: server code discovers Fly Sprites connectors and calls their gateway; provider credentials never enter the Sprite.
- Resend connector send transport in auth email delivery (no Authorization header; gateway injects credential; Idempotency-Key retained).
- Box connector provider (`src/integrations/box/connector-provider.ts`): org connector backed workspace connections with synthetic non-token rows, per-workspace folder allowlist, read/download/upload and evidence import unchanged; stage Box copy updated for connector mode.
- Tavily connector transport in PostgreSQL discovery and worker (search headers `X-Client-Name`/`X-Client-Source: flyio-sprites`; caps, reservations and usage ledger retained).
- Readiness/production gate updates for connector-backed providers; Gemini proposed conservative model/route `gemini-2.5-flash-lite` with stitching allowlists (live still disabled).
- **Bug fix found during live verification:** discovery planner ignored the stage career preference `targetRoles` (it read legacy `roles/titles/keywords`), so career jobs planned zero queries. `src/modules/discovery/planner.ts` now reads `targetRoles`; regression test added in `tests/unit/career-plan.test.ts`. Sprite was rebuilt/restarted with the fix.
- Sprite deployed from tracked + untracked source (excluding `.env*`, `node_modules`, `.next`, `.git`, SQLite); `npm ci` and production build succeeded on Node v26.10.0. Pre-PostgreSQL SQLite app/data archived as backup; Sprite checkpoint `v1` retained.

**Live verification evidence (2026-12-31, public Sprite URL + in-Sprite connector calls)**
- Health: `GET /api/health` 200, `runtime: "postgres"`, app/database/worker/queue `ok`, heartbeat 1–3 s.
- Public pages/legacy gates: `/stage/login`, `/stage/signup`, `/admin/login` 200; `/workspace/overview` 307 → `/stage/workspace`; `/overview` and `/api/auth/login` 404; unauthenticated stage/admin APIs 401.
- Owner sign-in/workspace and same-origin workspace update 200; admin password + TOTP login 200 `platform_owner`, aggregate overview 200, wrong MFA 401, customer→admin and admin→stage denied 401.
- Public signup created a distinct verified-owner workspace; verification and reset tokens issued, verify-email/forgot-password/reset-password endpoints 200; old password rejected 401; new password login 200; forged cross-tenant `workspaceId` 422. Verification/reset email links could not be read from the shared Resend account (connector list 403/retrieve 401), so single-use test tokens were operator-provisioned for the temporary test user after real signup/reset requests; two test emails went to the operator's Outlook alias. No `stage_auth_email_failed` log events.
- Resend connector live send: `POST /emails` 200 with id; status retrieval not permitted through connector (401).
- Box connector: root listing 200 (`Drafts`, `Evidence`), workspace connect 201 (`/stage/box?box=connected`), synthetic connection row with no provider tokens, `Evidence` folder approved, connector upload 201 of a 116-byte verification file, stage import 200 indexed with 1 evidence item and matching text; delete through connector 403 (verification file remains in Box `Evidence` for manual deletion).
- Tavily connector: usage endpoint reported plan Researcher, usage 8/1000 before and still 8 after (reporting lag/attribution observed); manual discovery completed `providerConfigured=true, queries=1, providerCalls=1, created=5, budgetExhausted=false` with five real "product engineer London" opportunities persisted; schedule enabled with consent at 604800 s (without consent 422), operator-pulled scheduled job completed in `mode=scheduled, queries=1, providerCalls=1, updated=5`, `lastRunAt` set, next run ~7 days ahead and next job queued; `usage_ledger` recorded exactly 2 completed request units within 20/day and 200/month caps.
- Gemini: connector model list 200 (50 models incl. `gemini-2.5-flash-lite`); status `CONSENT_REQUIRED` → grant → `BUDGET_NOT_CONFIGURED` → extraction 503 `MODEL_UNAVAILABLE` with live disabled and zero provider calls; consent withdrawn → `CONSENT_REQUIRED`; zero Gemini usage rows.
- Temporary test workspace/user (and its evidence, Box connection, schedule, jobs, usage, tokens) deleted after verification; final database has 1 user, 1 workspace, 1 platform admin. Temp credential/state files removed locally and remotely.
- Local checks: `npm run typecheck` passed; `tests/unit/career-plan.test.ts` 3 passed; unit tests `auth-email-delivery`, `production-readiness`, `gemini-direct-transport` 15 passed; `postgres-discovery.test.ts` 7 passed against local PostgreSQL; Box integration suites 24 passed.

**Known boundary / approvals still pending**
- Gemini live calls remain disabled pending operator approval of `gemini-2.5-flash-lite` and per-workspace daily/monthly request-unit budget caps; current extraction attempt returns 503 `MODEL_UNAVAILABLE` with zero spend.
- Support-access and retention proposed settings still need operator approval.
- Box per-workspace OAuth remains unsupported through the org-level connector; current flow is org connector + per-workspace folder approval/evidence isolation. Connector delete is not allowed, so the Box verification file needs manual removal.
- Resend connector does not expose message list/status retrieval; use Resend dashboard for delivery/bounce monitoring.
- Fly Machine must remain stopped while Sprite writes; rollback starts it only after stopping Sprite writes. See `docs/sprite-deployment-runbook.md` for handover, testing checklist, costs and fallback.
- All changes remain uncommitted on `main` until this handover commit; never commit `.env.production.local` or `.env.admin-mfa.local.json`.

## Follow-up verification, README rewrite and pending approvals — Fly Sprite (2026-12-31)

**Status:** Live app unchanged (`https://prospect-radar-bkwpp.sprites.app`, PostgreSQL runtime on the Fly Sprite); no code changes and no new provider spend in this pass. Existing Fly Machine remains stopped.

**Verification evidence (2026-12-31)**
- Live end-to-end harness: 49/49 checks passed — signup + verification (single-use) for two workspaces, password recovery (single-use, old password rejected), forged `workspaceId` 422, Box connect/allowlist/list/import/disconnect, admin password + TOTP (overview, audit, wrong-TOTP 401, customer/admin separation). Cleanup restored the baseline (1 user, 1 workspace, 1 platform admin; 0 Gemini usage/budget rows, 0 Box connections/folders, 0 orphan tokens, 0 notification outbox rows).
- Resend: two verification and one reset email dispatched during the run; 0 `stage_auth_email_failed` service-log events. Delivery read-back remains unavailable through the connector; manual dashboard check documented.
- Gemini connector: model list 200, 75 models, both `gemini-3.1-flash-lite` and `gemini-2.5-flash-lite` available. Live calls still disabled (`GEMINI_STAGING_LIVE_ENABLED=false`), zero spend.
- Fly Machine `prospect-radar-prod` re-checked: stopped. Sprite `http` service: running/always-on.

**Box cross-customer isolation finding (open)**
- Shared organization Box connector: workspace B (created via public signup) could list the shared Box root, select the same `Evidence` folder as workspace A, and list/import the same file. App-level scoping still holds (B using A's connection → 404; evidence rows separate per workspace). Documented in README and runbook; mitigation options (restrict Box connect to trusted owner workspace / disable for public signups; per-workspace Box OAuth; single-tenant warning) awaiting operator decision. No live behaviour changed.
- Box verification file `prospect-radar-sprite-verification-mybnl7s5.txt` still needs manual deletion in Box (connector delete 403).

**Documentation**
- README rewritten as the product story: 2027 problem framing, four tracks, prominent "How Prospect Radar Uses Box" and "Built on Fly.io Sprites" sections, integration status table (live vs configured vs not enabled), architecture diagram, end-to-end journey, security/privacy, live demo with fresh `screenshots/live-*.png` captures (not `live-box.png`; earlier slice/postgres screenshots are stale and unlinked), testing/verification, Hack-mas requirement map, deployment/operations and current limitations.
- `docs/sprite-deployment-runbook.md`: section 8 pending-approvals table updated with concrete proposals; new section 11 follow-up verification record; testing-checklist Gemini step corrected (panel is on `/stage/profile`).
- `docs/hackmas-submission.md`: corrected to separate the current PostgreSQL live build from the earlier SQLite demo-video baseline and to remove upload-back/approval claims for the hosted release; Box shared-account limitation stated.
- Older entries above redacted to remove a personal email address and workspace UUIDs.

**Pending operator approvals / decisions**
- Gemini live: approve model (`gemini-2.5-flash-lite` proposed) and per-workspace limits (20/day, 200/month, 1,000 total requests proposed; only one active period can be enforced with the current single-row budget schema — monthly 200 recommended first).
- Support access and retention policy: proposed settings in runbook section 8 awaiting approval.
- Box shared-connector isolation: choose mitigation.
- Resend: confirm delivery in the dashboard; delete the Box verification file manually.

**Local checks:** `npm run typecheck` passed; focused unit tests (`career-plan`, `auth-email-delivery`, `production-readiness`, `gemini-direct-transport`) passed. No code changed in this pass.


## Approved hardening follow-up — Box restriction, Gemini limits, retention, PG scheduling (2026-12-31)

**Status:** Deployed live to Sprite `prospect-radar` and verified. Local main has the changes; remote not pushed unless requested.

**Implemented**
- Box shared-connector restriction (server-side): `BOX_SHARED_CONNECTOR_WORKSPACE_IDS` allowlist, fail-closed when empty; `configured:false, restricted:true, connections:[]` for non-trusted workspaces; `403 BOX_RESTRICTED` on connect, folder listing/selection, import and evidence; disconnect remains allowed; local-OAuth provider unaffected; restricted panel on the Box page; callback redirects `restricted`. Regression tests in `tests/integration/box-connector-restriction.test.ts`.
- Gemini limits: `GEMINI_APPROVED_LIMITS = { daily: 20, monthly: 200, total: 1000 }`; migration `0017` changes `gemini_budgets` PK to `(workspace_id, provider, period)`; reservation checks all three periods and clamps configured values; UTC calendar resets; status returns `budgets[]` (plus compat `budget`); budget CLI accepts `--daily --monthly --total --enabled`. Concurrency and exhaustion tests updated/passing. Owner budgets configured 20/200/1000 enabled.
- Retention: migration `0017` adds paired RLS SELECT+DELETE policies for sessions, auth_tokens, platform_admin_sessions (expired > 30 days) and box_oauth_states (expired/consumed > 1 day); `purgeExpiredAuthState` runs every 6 hours in the embedded worker; only `pr_worker` holds DELETE and `pr_app` holds none; grants spec updated; `tests/integration/auth-retention.test.ts` added.
- Policy doc: `docs/support-access-and-retention-policy.md` (approved and in effect). Neon backup history retention verified via connector: **6 hours**, not 7 days; documented.
- Scheduled discovery verified live on the PG worker (enable with consent → job queued → worker completed `mode: scheduled` → schedule advanced → disable canceled queued next run). Legacy weekday SQLite automation `radar-daily` **paused** after verification. Fly Machine `prospect-radar-prod` still stopped.

**Live verification evidence**
- Box cross-customer live check: temporary second customer workspace — GET `/api/stage/box` 200 `{configured:false, restricted:true, connections:[]}`; connect → 403 `BOX_RESTRICTED`; folders → 403 `BOX_RESTRICTED`; select → 403 `BOX_RESTRICTED`; import → 403 `BOX_RESTRICTED`; evidence → 403 `BOX_RESTRICTED`. Owner workspace GET 200 `{configured:true, restricted:false}`. Temp workspace deleted; no Box rows created.
- Gemini controlled live attempt: owner login 200 → consent grant 200 → extraction 503 `MODEL_UNAVAILABLE` ("No completed usage was recorded"). Provider diagnostics (v1beta and v1, with/without model body field) returned HTTP 404: `gemini-2.5-flash-lite` "no longer available to new users; use models/gemini-3.5-flash-lite" (model list still includes it). Ledger: 1 `failed/provider_error` row, 0 units; budgets 0/20, 0/200, 0/1000; consent withdrawn; `GEMINI_STAGING_LIVE_ENABLED=false` restored; allowlist not changed.
- Health final: 200, `runtime: postgres`, app/database/worker/queue ok. Worker logged `postgres_auth_state_purged` on boot.
- Local: full suite 112 files / 544 tests passed against local PostgreSQL; `npm run typecheck` clean.
- DB state after pass: 2 users / 2 workspaces (owner + one earlier public-signup "Personal workspace" left intact), 1 platform admin, 0 Box connections/files, 1 disabled schedule row, 1 completed + 1 canceled scheduled discovery job, 3 enabled Gemini budget rows, 1 failed 0-unit Gemini ledger row.

**Docs updated:** README (Box restriction, Gemini limits + provider blocker, 6h Neon, approved policy, scheduler vs paused automation, verification record, requirement map, limitations), `docs/sprite-deployment-runbook.md` sections 3/4/7/8/10/11 plus new section 12, `docs/hackmas-submission.md`, this file.

**Pending operator decisions / manual tasks**
- Approve a replacement Gemini model (`gemini-3.5-flash-lite` provider-recommended, `gemini-3.1-flash-lite`, or keep 2.5 with live disabled); after approval update allowlist env + live flag and run exactly one controlled extraction.
- Confirm Resend delivery in the dashboard; delete leftover Box verification file `prospect-radar-sprite-verification-mybnl7s5.txt`.
