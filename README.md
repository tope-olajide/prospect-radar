# Prospect Radar

**Field Desk for opportunity work.** Prospect Radar keeps discovery, evidence, preparation and decisions in one tenant-isolated workspace.

**Live app:** <https://prospect-radar-bkwpp.sprites.app>

## What it does

Prospect Radar is a private workspace for one person working several goals at once: career moves, client acquisition, project discovery and long-term positioning. Every stored opportunity, fact and document is grounded in the workspace that owns it. The app does not invent opportunities or send anything without an explicit action.

The product runs on a single Fly.io Sprite with an embedded background worker. PostgreSQL is the only application database. Box supplies approved evidence folders, Tavily supplies live discovery results, Resend handles account email, and Gemini-backed extraction is consent- and budget-gated.

## Field Desk

The interface is a compact operating desk: a persistent workspace sidebar, a command palette (`Ctrl/Cmd + K`), summary cards, a review queue and stage-aware work surfaces.

| Area | Route | What you can do |
|---|---|---|
| Overview | `/workspace` | Review priority opportunities, decisions, profile readiness, recent runs and next actions. |
| Radar | `/workspace/radar` | Search, filter and inspect discovered opportunities. |
| Pipeline | `/workspace/pipeline` | Move opportunities through radar, qualified, preparing, submitted, conversation and closed stages. |
| Growth | `/workspace/growth` | Edit positioning and growth preferences stored with the workspace. |
| Preparation | `/workspace/preparation` | Create a draft from confirmed profile facts, edit it, save a revision and approve it. |
| Approvals | `/workspace/approvals` | Review pending generated documents and approve or return them. |
| Evidence | `/workspace/evidence` | Inspect imported source files, extracted profile facts and review flags. |
| Box | `/workspace/box` | Connect the approved Box folder, browse it and import evidence. |
| Jobs & automation | `/workspace/jobs` | Run discovery, inspect job history and manage consent-gated schedules. |
| Records | `/workspace/records` | Inspect the workspace's imported and derived records. |
| Notifications | `/workspace/notifications` | Manage notification preferences and inspect the outbox. |
| Profile | `/workspace/profile` | Maintain profile details, facts and per-track preferences. |
| Settings | `/workspace/settings` | Read workspace settings and access account controls. |

Auth routes are `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/verify-email` and `/resend-verification`. The platform operator area is `/admin/login` and `/admin`. Old `/stage/*` page URLs redirect to their `/workspace/*` equivalents; `/stage` redirects to `/workspace`.

## Core workflows

1. **Create an account.** Sign up with email and password, verify the email, then sign in to the workspace. Password recovery and resend-verification are self-service.
2. **Describe yourself.** Add manual facts or bring in facts from evidence. Each fact carries its type, source, confidence and status. Confirmed facts are the only facts eligible for generated drafts.
3. **Configure goals.** Use Career, Client Acquisition and Project Discovery for discovery, and Growth for positioning work. Track preferences and activation are stored per workspace.
4. **Discover opportunities.** A consented run builds bounded queries from active tracks and confirmed facts, calls the configured search provider and stores the results and usage. Runs and schedules are visible under Jobs.
5. **Bring evidence.** Connect Box, approve a folder, browse its files and import supported documents. Parsed text becomes searchable workspace evidence.
6. **Move the work.** Stage an opportunity in Pipeline, open its detail page and set the next action. Prepare a document from confirmed facts, save revisions and approve the exact revision you reviewed.
7. **Operate.** The embedded worker handles queued jobs, scheduled discovery, notification outbox delivery and retention cleanup. Health is reported at `/api/health`.

## PostgreSQL is the only database

The SQLite implementation was removed, including `better-sqlite3`, SQLite auth/session and worker paths, the `POSTGRES_STAGING_ENABLED` runtime switch, SQLite seed scripts, SQLite migration/snapshot tooling and tests that depended on them.

- Runtime, migrations, tests and browser verification all use PostgreSQL.
- There is no fallback database and no runtime switch back to SQLite.
- Workspace isolation relies on forced row-level security and a transaction-scoped tenant context.
- The production runtime uses least-privilege application and worker roles; migration credentials are operator-only.
- Historical ETL/import specifications are kept as records, not active installation paths.

Database connection environment names retain the `POSTGRES_STAGING_*` prefix for deployment compatibility: `POSTGRES_STAGING_DATABASE_URL`, `POSTGRES_STAGING_MIGRATION_URL` and `POSTGRES_STAGING_WORKER_DATABASE_URL`. They do not select a database engine.

## Box

Box is an optional document workspace that a customer connects to their own Box account. Access is server-side and workspace-scoped.

- Import only from folders an owner has explicitly approved.
- Supported imports are parsed into evidence; file listing, folder selection and evidence reads are all tenant-scoped.
- The shared Sprite Box connector is an operator exception, restricted by `BOX_SHARED_CONNECTOR_WORKSPACE_IDS` to explicitly trusted workspaces. It fails closed when the allowlist is empty or missing and is never a fallback for a customer workspace.
- Customer workspaces use their own Box OAuth authorization. Provider selection is per workspace, so app-managed connectors can remain enabled for Tavily, Gemini and Resend while Box OAuth is enabled for customers.
- Box deletion is not performed by the app.
- Generated-document upload back to Box is not implemented; approved documents stay in the workspace with their revisions.

See [Integration ownership](docs/integration-ownership.md) for the ownership matrix and the configuration required to enable per-customer Box OAuth.

## Integrations

| Integration | Owner | Customer setup | Notes |
|---|---|---|---|
| Box | Customer-managed, with an operator-only shared connector exception | Optional personal Box OAuth | Only customer-approved folders are readable. The shared connector is limited to trusted workspaces. |
| Tavily | App-managed | None | Consent-gated, bounded queries and a per-workspace usage ledger. |
| Gemini | App-managed | Consent and budget where enabled | Optional profile extraction; enable only with an operator-approved model. |
| Resend | App-managed | None | Verification and password-recovery email for the Prospect Radar account. |
| Neon | App-managed | None | Managed PostgreSQL store for all workspace data. |
| Fly.io | App-managed | None | Runs the application and embedded background worker. |

App-managed credentials remain in deployment secrets or the connector gateway, never in the repository, browser or logs. Customers do not need their own API keys for the app-managed services.

## Architecture

```text
Browser
  │ HTTPS
  ▼
Single Fly.io Sprite — Next.js App Router
  ├─ Field Desk pages (/workspace/*)
  ├─ Auth pages (/login, /signup, …)
  ├─ Admin console (/admin)
  ├─ API routes (/api/*)
  └─ Embedded PostgreSQL worker
        │
        ├──► PostgreSQL (RLS, tenant isolation, schedules, jobs, outbox)
        ├──► Box connector (approved evidence import)
        ├──► Tavily connector (bounded discovery)
        ├──► Resend (account email)
        └──► Gemini connector (consent- and budget-gated extraction)
```

- **Tenant context:** every request derives its workspace from the session and runs inside a PostgreSQL transaction with the tenant context set.
- **Public API surface:** auth under `/api/auth/*`, workspace data under `/api/profile`, `/api/onboarding`, `/api/tracks/[type]`, `/api/opportunities/[id]`, `/api/documents`, `/api/jobs`, `/api/schedules`, `/api/notifications`, `/api/box/*`, `/api/gemini/*` and `/api/health`.
- **Legacy compatibility:** `/stage/*` redirects at the page layer. No legacy SQLite API is mounted.

## Security

- Passwords are hashed; sessions use HTTP-only cookies and state-changing requests require a CSRF token bound to the browser session.
- `workspaceId` is never accepted from a client as an authorization source. Tenant context comes from the authenticated session.
- PostgreSQL row-level security is forced for runtime roles; the migration owner is not used by the app.
- Platform admin sessions are separate from customer sessions and require TOTP for admin login. Sensitive admin actions require confirmation and are audited.
- Discovery and Gemini extraction require consent and enforce usage budgets. Box access requires an approved folder.
- Secrets and database credentials are deployment-managed and must not be committed.

## Local development

Requirements: Node 22 or newer, npm, and a reachable PostgreSQL database. There is no native SQLite dependency.

```powershell
npm install
$env:POSTGRES_STAGING_DATABASE_URL = 'postgresql://user:password@localhost:5432/prospect_radar'
$env:POSTGRES_STAGING_MIGRATION_URL = $env:POSTGRES_STAGING_DATABASE_URL
$env:POSTGRES_STAGING_WORKER_DATABASE_URL = $env:POSTGRES_STAGING_DATABASE_URL
npm run postgres:migrate
npm run dev
```

Use `POSTGRES_STAGING_BOOTSTRAP_EMAIL`, `POSTGRES_STAGING_BOOTSTRAP_PASSWORD` and optionally `POSTGRES_STAGING_BOOTSTRAP_WORKSPACE` to create a first owner through `npm run postgres:bootstrap-owner`. Set the individual `POSTGRES_STAGING_*` feature flags only for the features you intend to exercise. The application database is PostgreSQL regardless of those flags.

## Verification

Run these checks from the repository root:

```powershell
npm run typecheck
npm test
npm run build
```

PostgreSQL integration tests use a disposable schema when `TEST_DATABASE_URL` is set. Without it those suites are reported as skipped, not replaced with SQLite tests. The tests cover migrations, tenant/RLS isolation, auth and retention, Box isolation, Gemini consent and budgets, jobs, discovery, notifications and the tracked workspace APIs.

A repeatable browser smoke script is at `scripts/verify-ui-pg.ts`. It signs in, adds a manual profile fact, creates and approves a document, visits every Field Desk area, checks the legacy redirect, opens the command palette and signs out. It requires a running PostgreSQL-backed app and `UI_E2E_BASE_URL`, `UI_E2E_EMAIL` and `UI_E2E_PASSWORD`.

A read-only deployment check is at `scripts/verify-live-fielddesk.ts`. It signs in, visits every canonical workspace route, captures screenshots in `artifacts/prod-ui/`, checks a legacy route redirect and the command palette, then signs out. It does not create or approve live data and uses the same `UI_E2E_*` variables.

Latest local verification (2026-12-31, PostgreSQL 18.4 test database):

- `npm run typecheck`: passed.
- `npm test` with `TEST_DATABASE_URL`: **50 test files / 272 tests passed**.
- `npm run build`: passed; all canonical routes were emitted.
- Browser smoke flow: **15 screenshots**, no console errors and no HTTP 4xx/5xx page loads after the final fixes.

Latest production verification (2026-12-31, [Field Desk deployment](https://prospect-radar-bkwpp.sprites.app)):

- `/api/health`: HTTP 200, `runtime: "postgres"`, `app`, `database`, `worker` and `queue` all `ok`.
- Read-only authenticated browser pass over every canonical workspace route: **15 screenshots**, clean sign-in, legacy `/stage/profile` redirect and command palette, with **no console or page errors**.
- The desired Sprite service was rebuilt and restarted for these changes; the deployed runtime source is commit `5e8ec20`.

## Deployment and operations

- [Sprite deployment runbook](docs/sprite-deployment-runbook.md)
- [PostgreSQL production runbook](docs/postgres-production-runbook.md)
- [Platform admin break-glass guide](docs/platform-admin-break-glass.md)
- [Support access and retention policy](docs/support-access-and-retention-policy.md)
- [SQLite removal record](docs/sqlite-removal.md)

The production URL above must be checked with `/api/health` after each deployment. A healthy PostgreSQL deployment reports `runtime: "postgres"`, with `database: "ok"`; worker and queue status depend on whether the worker is enabled for that environment.

## Current limitations

- Per-workspace Box OAuth is implemented but requires a production Box OAuth app and secrets before customers can connect personal Box accounts. Until then, only explicitly trusted workspaces can use the shared Sprite connector; other workspaces continue with manual profile and evidence entry.
- Approved documents are not uploaded back to Box.
- Notification outbox delivery is mocked; account emails are sent through Resend.
- Resend delivery/bounce status is not readable through the connector.
- Gemini extraction needs an operator-approved current model; budgets and consent do not make an unavailable model callable.
- Account deletion is operator-mediated after identity verification.
- Deployment is single-Sprite with an embedded worker; there is no horizontal scaling or multi-region failover.
- No SQLite fallback exists. If PostgreSQL is unavailable, the app reports degraded or unhealthy health and cannot serve workspace data.

## Historical records

Older design specifications, ETL import plans and demo reports are retained for audit history. They describe the pre-cutover SQLite build and are not current operating instructions. The current architecture, routes and verification steps are the ones documented in this README and the two runbooks linked above.
