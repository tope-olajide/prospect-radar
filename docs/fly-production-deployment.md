> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Fly.io + Neon production deployment (Prospect Radar)

Status: **live** (2026-12-31). The PostgreSQL customer experience was originally served from the main public HTTPS URL in the Fly **Personal Organization** (`personal`), with the platform admin boundary live and MFA enforced.

> **Hosting update (2026-12-31):** The active writer is now the Fly Sprite **https://prospect-radar-bkwpp.sprites.app** using real Sprites connectors (Box, Gemini, Neon, Resend, Tavily). This Fly Machine is **stopped** and retained as cold fallback only. Do not start it while the Sprite is writing to the shared PostgreSQL database. Current handover, testing checklist, costs and rollback: [sprite-deployment-runbook.md](sprite-deployment-runbook.md).

## Production target

| Item | Value |
|---|---|
| Public URL | https://prospect-radar-prod.fly.dev |
| Fly app | `prospect-radar-prod` |
| Fly organization | `personal` (Personal Organization, owner `tope_olajide@outlook.com`) |
| Fly region / Machine | `lhr` / `85e352b42e5128` (`shared-cpu-1x`, 1 GB, 1 Machine) |
| Public ingress | Shared IPv4 + dedicated IPv6 (values in the Fly dashboard) |
| Current image | `registry.fly.io/prospect-radar-prod:deployment-01MB642D9JXEYEGFJDFP66W1C4` |
| Database | Neon PostgreSQL 18.7 (production project; identifiers kept in operator records) |
| Neon organization / region | `aws-eu-west-2` (London) |
| Neon branch | main primary branch |
| Database / owner role | `neondb` / `neondb_owner` (migration and operator bootstrap only) |
| Least-privilege runtime roles | `pr_app` (web runtime), `pr_worker` (embedded worker) |
| First customer workspace | "Prospect Radar" (workspace identifier kept in operator records) |
| First customer login | Username `tope_olajide` or email `tope_olajide@outlook.com` |

The first-customer password is stored only in the local, git-ignored operator file `.env.production.local` as `POSTGRES_STAGING_BOOTSTRAP_PASSWORD`. That file also contains the Neon owner/migration URL and the runtime role URLs; it is ignored by both `.gitignore` and `.dockerignore`. Never paste its values into chat, tickets, source files or logs.

## Provisioning completed

- Created a fresh Neon project in London through the Vercel Neon marketplace integration (free plan); the existing unrelated Neon project was not used or modified.
- Applied migrations `0001` through `0016` as `neondb_owner` (`0016_slice12_admin_mfa.sql` adds platform admin TOTP MFA and recovery-code tables with runtime grants SELECT/INSERT/UPDATE and no DELETE).
- Created `pr_app` and `pr_worker` as non-superuser, non-createdb, non-createrole, non-inherit, non-replication, non-bypassrls logins with explicit `CONNECT` on `neondb`.
- Applied `specs/postgres-saas/neon-runtime-role-grants.sql` and verified `neon-runtime-role-check.sql` for both roles: **0 missing privileges, 0 extra privileges**, all protected checks false (no migration reads, no alias writes, no `CREATE` in `public`). Discovery grants were refreshed after the Tavily PG handler landed: `opportunities` and `opportunity_tracks` have `SELECT, INSERT, UPDATE`; `source_observations` has `SELECT, INSERT` only (no `UPDATE`/`DELETE`); no discovery table has `DELETE`.
- Provisioned the first customer owner/workspace with `postgres:bootstrap-owner`, then backfilled the workspace `profiles` and `onboarding_state` rows. `bootstrapStagingOwner` was fixed to create those rows on future bootstraps (matching normal registration).
- Fly secrets deployed (names only): `POSTGRES_STAGING_DATABASE_URL`, `POSTGRES_STAGING_WORKER_DATABASE_URL`, `OPERATIONS_ALERT_RECIPIENT`, `PROSPECT_RADAR_APP_URL`, `NOTIFICATION_ENCRYPTION_KEY`. The migration/owner URL is **not** stored in Fly.
- `fly.toml` runs PostgreSQL mode on the main URL, the embedded worker on, **platform admin on with recorded approval** (`POSTGRES_STAGING_ADMIN_ENABLED="true"` and `PRODUCTION_PLATFORM_ADMIN_APPROVED="true"`), and signup/discovery/scheduled-discovery off. HTTPS is forced and `/api/health` checks are enabled. `.dockerignore` was adjusted so the build can typecheck scripts that import test fixtures; no test data is copied into the runtime image.

## Platform admin (live, MFA required)

| Item | Value |
|---|---|
| Admin URL | https://prospect-radar-prod.fly.dev/admin/login |
| Admin overview | https://prospect-radar-prod.fly.dev/admin |
| Admin identity | `tope_olajide@outlook.com` (role `platform_owner`; identifier kept in operator records) |
| Password | Local git-ignored `.env.production.local` -> `POSTGRES_ADMIN_BOOTSTRAP_PASSWORD` |
| TOTP / recovery material | Local git-ignored `.env.admin-mfa.local.json` (contains `secret`, `otpauthUri`, `recoveryCodes`) |
| Public admin API | `/api/admin/overview`, `/api/admin/audit`, `/api/admin/auth/login`, `/api/admin/auth/logout`, `/api/admin/auth/csrf` |

**Login instructions**

1. Open `.env.admin-mfa.local.json` locally and import the `otpauthUri` into an authenticator app (or add the `secret` manually). Store the `recoveryCodes` offline, then delete the enrollment file once imported and stored.
2. Open https://prospect-radar-prod.fly.dev/admin/login, enter email `tope_olajide@outlook.com`, the password from `.env.production.local` (`POSTGRES_ADMIN_BOOTSTRAP_PASSWORD`), and the current 6-digit TOTP code (or an unused recovery code).
3. Every admin sign-in requires MFA. Each TOTP step is accepted once and each recovery code is single-use.
4. To enroll or rotate MFA, run the operator script against the owner/migration connection locally (it writes new material to the git-ignored file and never prints secrets):

   ```powershell
   node --env-file=.env.production.local ./node_modules/tsx/dist/cli.mjs scripts/postgres-enroll-admin-mfa.ts
   ```

   Re-running rotates the TOTP secret and invalidates all previous recovery codes.
5. Break-glass recovery steps are in [platform-admin-break-glass.md](platform-admin-break-glass.md).

## Live verification evidence (2026-12-31)

Final production checks against `https://prospect-radar-prod.fly.dev` all passed:

- `GET /api/health` -> HTTP 200, `runtime: "postgres"`, app/database/worker/queue all `ok`; worker heartbeat age ~1s.
- `GET /` and `GET /login` -> 200 PostgreSQL sign-in experience; HTTPS redirect from HTTP -> 301 HTTPS.
- `GET /workspace` -> 307 to `/stage/workspace`.
- `GET /overview`, `POST /api/auth/login` -> 404 (legacy SQLite paths blocked); `GET /admin` -> 404; `/stage/signup` shows "Registration is disabled"; `POST /api/stage/auth/signup` -> 404.
- Unauthenticated `GET /api/stage/workspace` -> 401; authenticated owner sign-in with the provisioned credentials succeeded.
- Workspace API returned the bootstrapped the owner workspace; workspace page, profile page/API, records page, notifications page and Box page all returned 200.
- Feature flags: `workerEnabled=true`, `discoveryEnabled=false`, `scheduledDiscoveryEnabled=false`; explicit tenant job tick returned HTTP 200 `outcome=empty`.
- Forged `workspaceId` on role track update -> HTTP 422; logout -> 200 and session revoked (`/api/stage/workspace` -> 401).
- Two-owner production smoke passed all checks (health, signup gate, unauthenticated denial, both owner sign-ins, A/B workspace separation, cross-tenant payload denial, feature flags, job tick). The temporary second owner/workspace was deleted afterward and verified absent (`users: 0`, `workspaces: 0` remaining).
- Local `npm run typecheck` passed; focused unit tests (`production-routing`, `production-readiness`, `admin-totp`, `auth-email-delivery`) passed; PostgreSQL integration suites (`postgres-migrations`, `postgres-admin`, `postgres-admin-http`) passed against a local test database (17 tests).
- Latest image `deployment-01MB642D9JXEYEGFJDFP66W1C4` deployed with direct Gemini transport, real PG Tavily discovery, discovery grants and readiness checks; `GET /api/health` -> 200 all `ok`; `/admin/login` -> 200 with MFA field; discovery flags remain off.
- Platform admin live verification (2026-12-31): `GET /admin/login` -> 200 with MFA field; unauthenticated `GET /admin` -> 307 to `/admin/login`; admin login with a wrong MFA code -> 401 and no session; valid TOTP -> 200 role `platform_owner`; `GET /api/admin/overview` -> 200 with `adminBoundary=enabled`, `signup=disabled`; `GET /api/admin/audit` -> 200 showing `admin.bootstrap`, `admin.mfa_enrolled` and `admin.signed_in` (`mfa=totp`); admin logout -> 200 and the old session -> 401. Leftover admin sessions were revoked after the check. No secret values appear in responses or audit metadata.
- No live Box, Gemini, Tavily or Resend calls were made; zero live provider spend is claimed.

## Feature status

| Feature | Status | Notes |
|---|---|---|
| PostgreSQL customer sign-in, sessions, workspace access | **Live** | Operator-provisioned first account only |
| Workspace settings, profile, onboarding state, tracks | **Live** | Fresh workspace profile backfilled; no SQLite data migrated |
| Imported records view | **Live (read-only)** | Page loads; fresh database has no imported records |
| Jobs, embedded worker, worker heartbeat/queue health | **Live** | `/api/health` reports worker/queue `ok`; manual tick works |
| Notifications page/settings | **Live page, delivery unverified** | No approved Resend sender/domain; no live sends |
| Box page | **Live page, integration disabled** | No live Box credentials configured; no live authorization |
| Public signup | **Disabled** | Signup API 404; signup page shows registration disabled |
| Platform admin | **Live** | Separate `/admin` boundary with password + TOTP MFA/recovery codes, audit log and single-use TOTP steps; enabled via recorded approval |
| Gemini / Tavily / discovery | **Disabled / implemented, unverified** | Direct Gemini transport and real PG Tavily discovery handler implemented and unit/integration tested; flags off, no live calls or spend |
| SQLite runtime in production | **Not used** | Blocked by production route gate; old data/volume preserved |

**Sprite host update (2026-12-31):** On the active Sprite host, public signup and password recovery, platform admin MFA, Resend auth email, Box connector evidence import, Tavily manual/scheduled discovery and the embedded worker were verified live against the same PostgreSQL database. Gemini remains live-disabled pending model/budget approval. Details are in [sprite-deployment-runbook.md](sprite-deployment-runbook.md). The Fly Machine feature states above describe this fallback host.

## First-account testing checklist

1. Open https://prospect-radar-prod.fly.dev over HTTPS and confirm the Prospect Radar sign-in page loads.
2. Sign in with username `tope_olajide` (or `tope_olajide@outlook.com`) and the password from `.env.production.local` (`POSTGRES_STAGING_BOOTSTRAP_PASSWORD`). Keep that file private.
3. Confirm redirect into the workspace and that the workspace page loads with name "Prospect Radar".
4. Update a workspace/profile field, reload and confirm persistence.
5. Open Profile and confirm the profile loads; add/edit a fact or track preference if desired.
6. Open Records and confirm the empty-state page loads.
7. Open Jobs and confirm the worker is enabled; run a manual tick (expected empty queue on a fresh account).
8. Open Notifications and confirm the page loads while live delivery is shown as disabled/unverified.
9. Open Box and confirm the page explains the integration is disabled; no live Box authorization is attempted.
10. Sign out and confirm protected pages require sign-in again.
11. Confirm `http://prospect-radar-prod.fly.dev` redirects to HTTPS; `/workspace/overview` redirects to `/stage/workspace`; `/overview` and `/api/auth/login` return 404.
12. Confirm `GET https://prospect-radar-prod.fly.dev/api/health` returns HTTP 200 with database/worker/queue `ok`.

### Platform admin testing checklist

1. Import the `otpauthUri` from `.env.admin-mfa.local.json` into an authenticator app and store recovery codes offline.
2. Open https://prospect-radar-prod.fly.dev/admin/login and sign in with `tope_olajide@outlook.com`, the password from `.env.production.local` (`POSTGRES_ADMIN_BOOTSTRAP_PASSWORD`), and the current TOTP code. Confirm the overview loads.
3. Sign out, then try a wrong MFA code and confirm sign-in is rejected without issuing a session.
4. Confirm the audit log lists `admin.bootstrap`, `admin.mfa_enrolled` and `admin.signed_in` without exposing secrets.
5. Confirm a customer session cannot access `/admin` or `/api/admin/**`.

## Operations commands

```powershell
# status, machines, releases
fly status -a prospect-radar-prod
fly machine list -a prospect-radar-prod
fly releases -a prospect-radar-prod

# logs (stream)
fly logs -a prospect-radar-prod

# restart the app
fly apps restart prospect-radar-prod

# deploy an update (Free plan: keep one Machine)
fly deploy -a prospect-radar-prod --yes --ha=false --remote-only

# secret names only (never print values)
fly secrets list -a prospect-radar-prod
```

Operator-only database commands run from the repo with the local git-ignored env file (never copy the migration URL into Fly):

```powershell
# readiness gate
node --env-file=.env.production.local ./node_modules/tsx/dist/cli.mjs scripts/postgres-production-readiness.ts

# apply new migrations as owner/migration role
node --env-file=.env.production.local ./node_modules/tsx/dist/cli.mjs scripts/postgres-migrate.ts
```

To change a Fly secret without exposing the value in shell history or logs, pipe a `NAME=VALUE` line to `fly secrets import -a prospect-radar-prod --stage` and then deploy (or `fly secrets deploy`).

## Rollback and recovery

- **Primary host is now the Sprite:** `https://prospect-radar-bkwpp.sprites.app` (Sprite `prospect-radar`) is the active writer. This Fly Machine is **stopped** as the cold fallback; start it only after stopping Sprite writes.
- **Old Fly app:** `prospect-radar-olajide` in shared organization `temitope-olajide-930` remains suspended and untouched; old SQLite volume `vol_4qoyw36e228xwgwr` is preserved. Do not destroy it until the PostgreSQL deployment is fully accepted.
- **Before any production writes:** the previous image can be redeployed from Fly releases. No SQLite data migration was performed.
- **After production writes begin:** do not restore the stale SQLite snapshot. Use a schema-compatible app rollback or a Neon point-in-time restore/new branch, then report the actual recovery point and data-loss window as described in [postgres-production-runbook.md](postgres-production-runbook.md) and [slice11-operator-checklist.md](slice11-operator-checklist.md).
- **Neon retention:** the free plan has limited history/retention; confirm the Neon dashboard retention before relying on PITR for production recovery.

## Monthly cost estimates (approximate; verify in dashboards)

| Item | Estimate |
|---|---|
| Fly Personal Organization | Free plan, card on file, $5/month usage credit; current billing dashboard showed $0 usage due this cycle |
| Fly Machine (`shared-cpu-1x`, 1 GB) | **Stopped** as cold fallback; ~$6/month gross when running (roughly $0–$1/month net after the Free-plan $5 credit at low usage) |
| Fly Sprite (active host, max 2 CPU / 2 GB / 10 GB) | Billed as Fly organization usage against the Personal Free plan's monthly credit; check the Fly billing dashboard for the current cycle |
| Fly networking | Shared IPv4 and dedicated IPv6 included on this app; no dedicated IPv4 allocated |
| Neon (Vercel-managed) Free plan | $0/month (fresh London project; suitable for a light single-customer load) |
| Optional Neon Launch upgrade | ~$19/month if longer retention/PITR or higher limits are needed |
| **Estimated total now** | **~$0–$1/month net on Fly Free + Neon Free**, before any optional upgrades or overages |

## Repo / security notes

- All production runtime and operator changes are currently **uncommitted on `main`** (including `fly.toml`, `.dockerignore`, production routing, stage copy, admin/ops scripts/docs and the bootstrap scaffold fix). Review and commit them when ready.
- Never commit `.env.production.local`, `.env.admin-mfa.local.json`, the Neon owner URL, role passwords, TOTP secrets/recovery codes, session cookies or provider keys.
- Only the `pr_app` and `pr_worker` connection URLs are in Fly secrets; DDL/migration capability stays with `neondb_owner` locally.
- Platform admin is live with MFA. Public signup, Box, Gemini, Tavily and Resend remain off/unverified until the operator supplies credentials/budgets and approves activation (see below).

## Pending activations and operator decisions

These are blocked on operator-provided credentials/budget decisions. Values go only into Fly secrets or the local git-ignored `.env.production.local`; never into chat, source files or logs.

| Capability | Code status | Needed before activation |
|---|---|---|
| Public signup + password recovery (Resend) | Resend auth email adapter implemented and deployed; signup remains off | `RESEND_API_KEY`; sender env `PROSPECT_RADAR_RESEND_FROM=no-reply@theatomicshift.com`, `PROSPECT_RADAR_RESEND_DOMAIN=theatomicshift.com`, `STAGE_AUTH_EMAIL_ADAPTER=resend`, `STAGE_AUTH_PUBLIC_URL=https://prospect-radar-prod.fly.dev`; then set `POSTGRES_STAGING_SIGNUP_ENABLED="true"` + `PRODUCTION_PUBLIC_SIGNUP_APPROVED="true"` and record approval. |
| Gemini profile extraction | Direct Google Generative Language transport implemented (uses `GEMINI_API_KEY`, no Sprite gateway needed); still disabled | `GEMINI_API_KEY`; `GEMINI_STAGING_ENABLED="true"`, `GEMINI_STAGING_LIVE_ENABLED="true"`; `PROSPECT_RADAR_GEMINI_MODEL`, matching `GEMINI_STAGING_ALLOWED_MODELS`, `PROSPECT_RADAR_GEMINI_GENERATE_PATH=v1beta/models/<model>:generateContent` and matching `GEMINI_STAGING_ALLOWED_ROUTE_PATHS`; `PRODUCTION_LIVE_PROVIDERS_APPROVED="true"`; plus agreed per-workspace request-unit caps (daily/monthly/total) set via the admin budget control/script before enabling. Optional `GEMINI_API_BASE_URL` defaults to `https://generativelanguage.googleapis.com`. |
| Tavily live + scheduled discovery | Real PostgreSQL discovery handler implemented: when `TAVILY_API_KEY` is set it requires per-workspace `TAVILY_DAILY_REQUEST_CAP` and `TAVILY_MONTHLY_REQUEST_CAP` (fails closed with `BUDGET_NOT_CONFIGURED` if missing), bounds each run with `TAVILY_MAX_QUERIES_PER_RUN` (default 2, 1-5) and `TAVILY_MAX_RESULTS_PER_QUERY` (default 5, 1-10), reserves/settles requests in `usage_ledger`, persists opportunities/append-only source observations/track links, and completes with `budgetExhausted=true` when caps are hit. Without `TAVILY_API_KEY` jobs complete with zero provider calls. Readiness gate now blocks discovery flags unless the key and positive caps are configured and `PRODUCTION_LIVE_PROVIDERS_APPROVED=true`. Still disabled | `TAVILY_API_KEY`; agreed daily/monthly request caps and scheduled frequency/interval; `PRODUCTION_LIVE_PROVIDERS_APPROVED="true"`; then enable `POSTGRES_STAGING_DISCOVERY_ENABLED="true"` and/or `POSTGRES_STAGING_SCHEDULED_DISCOVERY_ENABLED="true"`. |
| Box per-workspace OAuth | Box OAuth flow implemented; integration disabled | Operator-created Box OAuth app: `BOX_CLIENT_ID`, `BOX_CLIENT_SECRET`, `BOX_OAUTH_REDIRECT_URI=https://prospect-radar-prod.fly.dev/api/stage/box/callback`, `BOX_OAUTH_SCOPES`; token keyring `BOX_TOKEN_ENCRYPTION_KEYS` (keyed map with legacy "1") and `BOX_TOKEN_ENCRYPTION_ACTIVE_KEY_ID`; `BOX_STAGING_ENABLED="true"`; `PRODUCTION_LIVE_PROVIDERS_APPROVED="true"`. |
| Support access + retention policy | Awaiting operator approval before activation documentation is finalized | Approve support-access and retention settings. |