# Prospect Radar

**Live app:** <https://prospect-radar-bkwpp.sprites.app> · **Demo video (63s):** <https://github.com/tope-olajide/prospect-radar/releases/tag/hackmas-2026> · **Hack-mas 2026 submission (Box partner category):** [docs/hackmas-submission.md](docs/hackmas-submission.md)

## 1. What Is Prospect Radar?

Prospect Radar is a personal opportunity agent that runs on a single Fly.io Sprite. You describe who you are and what you are looking for. It keeps a shared, evidence-backed profile, turns that profile into focused searches across the tracks you switch on, stores what it finds, and remembers where every fact came from — so you can act on opportunities with proof instead of hunches.

It is built for one person doing several things at once: looking for a job, finding clients, bidding on projects, and growing a reputation. It runs on Fly.io Sprites with Box as the document and evidence workspace, Tavily for live public discovery, Neon PostgreSQL for durable storage, Resend for account emails, and a consent- and budget-gated Gemini path whose live calls are currently disabled after the provider rejected the approved model.

## 2. The Problem

It is 2027, and finding the next job, client, project or partnership has never been harder to do deliberately.

- Job boards, freelance marketplaces, tender portals, newsletters and social feeds all hold fragments of the same answer, in different formats, with different search rules.
- Each goal needs a different story: a career move needs role fit and tailored applications; client acquisition needs an ideal customer profile and signs of demand; project discovery needs scope, budget and deadline awareness.
- People end up pasting their whole professional life into yet another tool, retyping it for every goal, and losing track of which experience or file backed up which claim.
- Most matching tools give a score and a shortlist, not evidence. When something turns out to be wrong or stale, there is no way to see where the claim came from.
- Doing this well means running several searches in parallel without letting one goal silently overwrite another.

## 3. The Solution

Prospect Radar gives one person a private workspace where everything is linked to evidence and every action you take is explicit.

1. **Describe yourself once.** Write a short description; the workspace records profile facts, each with provenance, a confidence level and a version. You can add, confirm, edit or reject every fact. Nothing becomes "true" without your say-so.
2. **Switch on the tracks you need.** Career, Client Acquisition and Project Discovery each keep their own strategy, and you can run them at the same time. The shared profile and evidence library feed all of them. Tracks change only when you activate or edit them.
3. **Use Box as your evidence library.** Connect Box, approve a folder, list its files, and import the ones you want into your workspace. Imported documents become evidence in your profile.
4. **Let discovery do the reading.** A planner turns your active tracks and confirmed facts into bounded search queries; Tavily returns real public results that are stored as opportunities with their sources and usage recorded against hard caps.
5. **See what it is doing.** Jobs, schedules, imported records and the notification outbox are visible in the workspace. Nothing is sent, published or submitted behind your back. Account emails are the only live outbound mail in this release.

## 4. Who It Helps

- **Independent professionals and freelancers** who sell services and need a repeatable way to find companies that fit their ideal customer profile.
- **Job seekers and career switchers** who want role-focused discovery, clear fit evidence and a record of what was found and when.
- **Consultants, studios and small agencies** looking for published projects, RFPs, commissions and contracts that match their scope and skills.
- **Builders building a reputation** who want to see which skills are repeatedly requested and where their evidence is thin — the Growth & Positioning track is designed for this.
- **One person, several goals.** The canonical example from the product spec is an engineer who activates a Career track for remote frontend roles, a Client Acquisition track for SaaS website services, and a Project Discovery track at the same time — one profile, one evidence library, three strategies.

## 5. The Tracks

| Track | Who it is for | What it focuses on | In the live app today |
|---|---|---|---|
| **Career** | Job seekers, career switchers | Target roles, locations, seniority and work preferences; role discovery and fit evidence; later: tailored applications and pipeline | Editable and active for discovery |
| **Client Acquisition** | Freelancers, consultants, service businesses, agencies | Ideal customer profile: services, target industries, customer types; finding companies and signs of demand | Editable and active for discovery |
| **Project Discovery** | Studios, contractors, consultancies | Published projects, RFPs, commissions and contracts; project types, scope, budget and deadlines | Editable and active for discovery |
| **Growth & Positioning** | Anyone building a long-term reputation | Recurring requested skills, evidence gaps, portfolio additions, positioning and channel effectiveness | Designed in the product specification; preserved as a listable track in the earlier stage build, **not yet editable or analysed in the hosted release** |

**How tracks work together:** each track has its own preferences, an active flag, an explicit activation confirmation and scoring weights. The discovery planner reads the active tracks — client preferences such as services and target industries, project types, and career target roles — and falls back to confirmed profile facts when a track is sparse. Activating a track is a deliberate act; the app does not silently change a goal.

## 6. Key Features

In the hosted PostgreSQL release you can:

- **Create an account and workspace** — public sign-up with email and password (minimum 12 characters), a single-use verification link valid for 24 hours, resend verification, self-service password recovery (single-use link valid for 30 minutes; a reset signs out previous sessions), sign-in and sign-out.
- **Onboard yourself** — describe yourself in your own words, review the facts the workspace proposes, confirm, edit or reject them, choose your tracks and finish.
- **Maintain a profile with provenance** — add facts manually, confirm, edit or reject them; each fact keeps its source, confidence and version history.
- **Configure three editable discovery tracks** — Career, Client Acquisition and Project Discovery, with preferences, activation, confirmation and scoring weights.
- **Import evidence from Box** — connect, approve a folder, list files, import supported documents (PDF, DOCX, text; up to 10 MB), preview the parsed text and disconnect. The shared Box connector is restricted server-side to the trusted owner workspace; all other workspaces see a restricted page and receive `403 BOX_RESTRICTED` until per-workspace Box OAuth exists. See [How Prospect Radar Uses Box](#7-how-prospect-radar-uses-box).
- **Run discovery with budgets** — enqueue a manual discovery run, run it, cancel it, and enable a schedule only with explicit consent. Per-workspace caps: 20 Tavily requests per day and 200 per month, at most 2 queries per run and 5 results per query. Every provider request is recorded in a usage ledger.
- **Inspect imported records** — a read-only view of what the workspace holds.
- **Manage notification preferences** — preferences and an outbox are available; in this release notification email delivery is mocked, while account emails (verification, recovery) are sent for real through Resend.
- **Give consent for Gemini-assisted profile extraction** — status, consent grant/withdraw, and per-workspace request budgets: **20/day, 200/month, 1,000 lifetime** (UTC calendar resets for daily and monthly), with concurrency-safe reservation and an idempotent request id. Live calls are currently disabled after the provider rejected the approved `gemini-2.5-flash-lite` model as unavailable to new users, so an extraction attempt returns `503 MODEL_UNAVAILABLE`, records no completed usage and spends nothing. Manual profile entry remains available.
- **Operate as platform admin** — sign in with password plus TOTP, see an aggregate overview, read the audit log, and suspend, reactivate or adjust quota for a workspace. Sensitive actions require a reason, exact confirmation and password re-entry, and are audited. Customer and admin sessions are separate.

### What is intentionally not in this release

The original product design describes more than the hosted release currently ships. **Not reachable in the hosted PostgreSQL app today:** the editable Growth & Positioning track and its analytics, opportunity assessment screens, tailored document generation and review, approval-gated upload of outputs back to Box, application/client/project pipeline and outcomes, follow-ups, live notification emails, and per-workspace Box OAuth. The earlier SQLite demo build — shown in the demo video — exercised some of those flows; the live app now runs the PostgreSQL build and legacy routes return 404. The [Current Limitations](#17-current-limitations) section lists this precisely.

## 7. How Prospect Radar Uses Box

Box is the document and evidence workspace of Prospect Radar, reached only through a Fly.io Sprites connector. No Box credential is stored in the app, the browser, the Sprite filesystem or the repository.

- **Document library.** In the trusted owner workspace you connect Box, approve specific folders as an allowlist, and browse files only inside approved folders. Files outside the allowlist are refused (`403 BOX_RESTRICTED`). Access to the shared connector is limited server-side to the workspace allowlist in `BOX_SHARED_CONNECTOR_WORKSPACE_IDS` (fail-closed when empty).
- **Evidence-backed profiles.** Imported files are parsed (PDF, DOCX, plain text and similar, up to 10 MB), stored as workspace evidence, and previewable. Facts in your profile can point back to that evidence, so a claim can be traced to the document it came from.
- **Matching and selection.** Discovery and profile decisions draw on confirmed facts and the evidence behind them; the workspace shows what was imported rather than hiding it.
- **Approval and upload-back (design, earlier build).** The product design requires an explicit per-workspace folder allowlist and a separate human approval before any generated document is written to Box, with reconciliation if an upload outcome is uncertain. That flow was exercised on the earlier SQLite demo build; the hosted PostgreSQL release does **not** yet include document generation, approval or upload-back.
- **Traceability.** Workspace evidence rows, Box folder allowlist rows and the usage/audit records are stored in PostgreSQL, scoped per workspace.
- **Connector and authorization model.** Box is connected through a Fly.io Sprites organization-level Box connector. All Box calls happen server-side inside the Sprite; the connector gateway injects the credential. Workspace connections are recorded as workspace-scoped rows with no provider tokens.
- **Shared-connector restriction (interim isolation).** The connector is still authorized once at the platform's Box account level, so instead of letting other customers browse the same account, the app denies all shared-connector Box operations for any workspace outside the trusted owner allowlist — enforced in the API, the Box page, folder listing/selection, file import, evidence and the OAuth callback, and in background paths. Other workspaces get `configured: false, restricted: true` and `403 BOX_RESTRICTED`; disconnect remains available for cleanup. Public signup stays open for the rest of the product. Per-workspace Box OAuth is the next step and is not yet implemented; the owner workspace itself still uses the single platform Box account.
- **Regression tests.** Automated tests create a second customer workspace and prove it cannot list folders, select a folder, import files, read evidence or start a connect flow, nor use the owner workspace's connection. A live cross-customer check against the deployed app is recorded in [Testing and Verification](#15-testing-and-verification).
- **Delete is not permitted** through the connector (HTTP 403). Removing files from Box must be done in Box itself.

## 8. Built on Fly.io Sprites

Prospect Radar's runtime is a single Fly.io Sprite in the Fly Personal organization. The Sprite is the product, not a deployment afterthought.

- **Persistent runtime.** One Sprite runs the Next.js application and an embedded, lease-protected background worker in the same process. The `http` service listens on port 3000 with an always-on restart policy, so the public URL is reachable at any time.
- **Sprites connectors keep keys off the Sprite.** Box, Gemini, Neon, Resend and Tavily are reached through Fly.io Sprites connectors. The server discovers a connector and calls its gateway; the Fly control plane injects the provider credential. No provider API keys (`BOX_CLIENT_SECRET`, `TAVILY_API_KEY`, `GEMINI_API_KEY`, `RESEND_API_KEY`) exist on the Sprite.
- **Durable storage.** Application and runtime files live at `/home/sprite/prospect-radar/app` on the Sprite's durable root; PostgreSQL data lives in Neon and is reached through the Neon connector with least-privilege runtime roles. The pre-PostgreSQL data is kept only as a backup.
- **Scheduled automations.** Discovery runs are scheduled per workspace (300–604800 seconds), require explicit workspace consent, and are queued and processed by the embedded PostgreSQL worker as `discovery.scheduled` jobs with dedupe keys. Verified live on 2026-12-31: enabling the owner schedule with consent queued a job, the worker claimed and completed it, the schedule advanced to the next interval, and disabling the schedule canceled the queued next run. The earlier weekday 06:00 `Africa/Lagos` SQLite automation (`radar-daily`) is **paused** now that PostgreSQL scheduling is verified, and is kept as a paused historical definition. The pre-PostgreSQL data remains only as a backup.
- **Service URL.** The public endpoint is <https://prospect-radar-bkwpp.sprites.app>, routed to the Sprite's `http` service. Service-specific internal URLs are never published in this repository.
- **Checkpoints and recovery.** A Sprite checkpoint (`v1`) and a pre-PostgreSQL backup are retained for host recovery; PostgreSQL recovery uses Neon backups/PITR. Neon's backup history retention for this project was verified on 2026-12-31 as **6 hours** (point-in-time recovery window), so recovery older than 6 hours requires a plan upgrade. The old Fly Machine `prospect-radar-prod` is **stopped** and kept as a cold fallback under a single-writer rule.
- **On-Sprite vs external.** On the Sprite: the web app, embedded worker, scheduler and retention sweep, session and connector clients. External: Neon PostgreSQL (data), Box (documents), Tavily (public search), Resend (account email), Gemini (configured, live calls disabled).

## 9. Integrations

| Integration | Role | Status in the live app | Notes |
|---|---|---|---|
| **Box** | Document library and evidence import | **Live for the trusted owner workspace only** (via Sprites connector) | Shared connector is restricted server-side to `BOX_SHARED_CONNECTOR_WORKSPACE_IDS`; every other workspace gets `403 BOX_RESTRICTED` on connect, folder listing/selection, import and evidence until per-workspace OAuth exists. No upload-back of generated documents in this release; delete not permitted via connector. |
| **Tavily** | Public opportunity discovery | **Live** (via Sprites connector) | Manual and scheduled discovery; caps 20 requests/day and 200/month per workspace, 2 queries per run, 5 results per query. The connector's usage endpoint reporting lagged observed searches; the app's usage ledger enforces and records the caps. |
| **Gemini** | Model-assisted profile extraction | **Configured, live calls disabled** | Connector connected; consent, concurrency and budget gates enforced (20/day, 200/month, 1,000 lifetime per workspace; UTC resets). The approved model `gemini-2.5-flash-lite` is rejected by the provider as no longer available to new users (HTTP 404; provider recommends `gemini-3.5-flash-lite`), so live calls are disabled pending operator approval of a replacement. One controlled attempt recorded 0 completed units and no spend. |
| **Resend** | Account emails (verification, password reset) | **Live** for auth email | Sender domain configured; sends are accepted and no send-failure events were logged. Delivery status read-back is not available through the connector — check the Resend dashboard. Notification emails are mocked in this release. |
| **Neon PostgreSQL** | Primary durable store | **Live** | Row-level security forced; runtime roles `pr_app` and `pr_worker` are least-privilege; the owner role is operator-only and never on the Sprite. |
| **Fly.io Sprites** | Application runtime, worker, connectors, automation | **Live** | Single `http` service, embedded worker, connectors keep provider keys off the Sprite. PostgreSQL workspace schedule verified live; legacy SQLite weekday automation paused. Fly Machine fallback stopped. |

## 10. How It Works: An End-to-End Journey

1. **Sign up.** Open the live app, choose *Create account*, enter your email and a password of at least 12 characters. Resend sends a verification link; open it to activate the account.
2. **Sign in.** You land in your private workspace.
3. **Onboard.** Describe what you do and what you are looking for. Review the facts the workspace proposes — confirm, edit or reject each one — then choose the tracks you want and finish.
4. **Refine your profile and tracks.** Add or correct facts with their source and confidence. Turn Career, Client Acquisition and/or Project Discovery on with an explicit confirmation, and set preferences such as target roles, services and target industries, or project types.
5. **Bring your evidence.** On the Box page, connect, approve a folder, list its files and import the documents that support your profile. Preview the parsed text; disconnect whenever you like.
6. **Run discovery.** On the Jobs page, enqueue a manual discovery run and watch it complete with provider calls recorded and opportunities persisted. Enable a schedule with explicit consent and choose the interval.
7. **Review what was found.** Browse jobs and imported records; check the notification preferences and outbox.
8. **Operate (platform admin).** The operator signs in at `/admin/login` with password plus an authenticator code, reviews aggregate counts and the audit log, and performs workspace actions only with a reason, exact confirmation and password re-entry.

## 11. Architecture

```text
Browser (HTTPS)
  │
  ▼
Fly.io Sprite "prospect-radar" — public http service, port 3000
  ├─ Next.js application (pages /stage/*, admin /admin/*, APIs /api/*)
  ├─ Embedded lease-protected worker (jobs, schedules, discovery)
  └─ Server-side connector clients
        │
        ├──► Sprites connector gateway ──► Box        (documents, evidence import)
        ├──► Sprites connector gateway ──► Tavily     (public search, capped)
        ├──► Sprites connector gateway ──► Resend     (account email)
        ├──► Sprites connector gateway ──► Gemini     (configured; live calls disabled)
        └──► Sprites connector gateway ──► Neon       (PostgreSQL, RLS, least privilege)

Durable state: Neon PostgreSQL (primary) + Sprite durable root /home/sprite/prospect-radar/app
Recovery: Neon backups/PITR · Sprite checkpoint v1 · stopped Fly Machine cold fallback
```

- **Public routes:** `/` and `/login` open sign-in; `/stage/login`, `/stage/signup`, `/stage/forgot-password`, `/stage/reset-password`, `/stage/verify-email`, `/stage/resend-verification`; the workspace pages `/stage/workspace`, `/stage/profile`, `/stage/box`, `/stage/jobs`, `/stage/records`, `/stage/notifications`; admin at `/admin/login` and `/admin`; health at `/api/health`.
- **Legacy routes** such as `/overview` and `/api/auth/login` return 404; `/workspace/*` redirects to `/stage/workspace`.

## 12. Security and Privacy

- **Authentication:** passwords are hashed; sessions are HTTP-only cookies bound to the same origin with CSRF tokens. Verification and reset tokens are single-use and time-limited; a password reset revokes earlier sessions.
- **Tenant isolation:** every workspace request derives the workspace from the session, never from a client-supplied `workspaceId` (a forged value is rejected with `422`). PostgreSQL row-level security is forced for the runtime roles, which hold only the privileges they need; the owner role exists only in the operator's local environment.
- **Admin boundary:** platform admin requires TOTP in addition to the password. Sensitive actions require a reason, exact confirmation and password re-entry and are written to an audit log. Admin sessions cannot use customer endpoints and customer sessions cannot use admin endpoints.
- **Credentials:** provider keys stay in the Fly connector gateway and are never stored in the Sprite, browser, repository or logs. Operator credentials and MFA material live only in local, git-ignored files.
- **Approval-gated actions:** discovery schedules need explicit consent; Gemini needs consent and a budget gate; Box access is limited to an approved folder allowlist. Account email is the only live outbound communication.
- **Support access and retention (approved and in effect):** platform admins see aggregate counts and metadata only and never silently read or impersonate tenant content; customer content requires explicit written consent, is reason-scoped and time-boxed to at most 24 hours, and every access is logged. Admin audit is kept 12 months; service logs 30 days; expired sessions and auth tokens are purged by the worker 6-hourly once past the 30-day post-expiry window; Neon PITR history is 6 hours as verified. Account deletion is operator-mediated after identity verification with a 7-day processing target; there is no self-service deletion yet. Full policy: [docs/support-access-and-retention-policy.md](docs/support-access-and-retention-policy.md).

## 13. Live Demo

**Open the live app:** <https://prospect-radar-bkwpp.sprites.app> — sign in, or create an account at `/stage/signup`. Demo credentials are provided privately in the Hack-mas submission entry and are not committed here.

**Watch the 63-second demo video:** <https://github.com/tope-olajide/prospect-radar/releases/tag/hackmas-2026> (also in the repo at [videos/prospect-radar-hackmas-demo.webm](videos/prospect-radar-hackmas-demo.webm)). The video was recorded on the earlier SQLite demo build of the same Sprite; the live app is now the PostgreSQL build described in this README.

| Public sign-in | Create an account | Password recovery |
|---|---|---|
| ![Sign-in page of the live app](screenshots/live-login.png) | ![Sign-up page with email, password and confirmation](screenshots/live-signup.png) | ![Forgot-password page](screenshots/live-password-recovery.png) |

| Platform admin sign-in | Profile and tracks | Jobs and worker |
|---|---|---|
| ![Admin sign-in with password and authenticator code](screenshots/live-admin-login.png) | ![Profile and tracks page](screenshots/live-profile.png) | ![Jobs page showing worker, discovery and schedule status](screenshots/live-jobs.png) |

| Imported records | Notifications |
|---|---|
| ![Imported records page](screenshots/live-records.png) | ![Notification preferences and outbox](screenshots/live-notifications.png) |

Screenshots were captured from the live app at the public URL above with the workspace owner view; the owner workspace shown contains no personal data.

**Health check:** <https://prospect-radar-bkwpp.sprites.app/api/health> returns HTTP 200 with `runtime: "postgres"` and app, database, worker and queue all `ok`.

## 14. Getting Started

Requirements: Node 22 or newer, npm, and the native build tools needed by the legacy `better-sqlite3` dependency. The production Sprite was validated on Node v26.10.0.

```powershell
npm install
npm run dev
```

Useful checks:

```powershell
npm run typecheck
npm test
npm run test:e2e
npm run build
```

Local configuration is documented in the [Sprite deployment runbook](docs/sprite-deployment-runbook.md). Never commit a database, `.env`, connector URL or provider credential. The PostgreSQL runtime is configured through environment variables and migrations under `src/db/postgres/migrations`; see the [PostgreSQL production runbook](docs/postgres-production-runbook.md).

## 15. Testing and Verification

**Verified against the live Sprite (2026-12-31):**

- **Health and routing:** `/api/health` → 200, `runtime: "postgres"`, app/database/worker/queue `ok`; public pages, admin sign-in and legacy 404/redirect behavior confirmed.
- **End-to-end live harness (49/49 checks passed):**
  - Sign-up, verification (single-use, replay rejected), sign-in, workspace load; password recovery (single-use, replay rejected, old password rejected, new password accepted).
  - Forged `workspaceId` in a track request → 422.
  - Box: separate connection rows per workspace; folder listing, allowlist, folder selection, file listing, evidence import; a second workspace cannot use the first workspace's connection (404) and its evidence rows are separate. That harness exposed the **shared-account limitation** (the second workspace could browse and import from the same Box folder), which drove the follow-up restriction below.
  - Admin: password + TOTP sign-in (wrong code → 401), aggregate overview, audit log, customer/admin session separation.
  - Resend: two verification emails and one reset email dispatched with zero send-failure log events.
  - Cleanup restored the database to its baseline (1 user, 1 workspace, 1 platform admin) with zero Gemini usage, zero Box connections and zero orphan tokens.
- **Tavily:** manual and scheduled discovery completed with real results; the usage ledger recorded exactly the requests made, within caps.
- **Fallback:** the Fly Machine `prospect-radar-prod` is confirmed **stopped**; the Sprite `http` service is running.

**Follow-up verification (2026-12-31, after the hardening changes):**

- **Box cross-customer isolation (automated):** regression tests create a second customer workspace and prove it cannot start a connect flow, list folders, select a folder, import files or read evidence (all `403 BOX_RESTRICTED`), gets `configured:false, restricted:true, connections:[]` from `GET /api/stage/box`, and cannot use the owner workspace's connection. Disconnect remains allowed for cleanup and local-OAuth (non-shared) providers are unaffected.
- **Box cross-customer isolation (live):** a temporary second customer workspace was created and signed in against the live app. `GET /api/stage/box` → 200 `{configured:false, restricted:true, connections:[]}`; `POST /api/stage/box/connect`, `GET /api/stage/box/folders`, `POST /api/stage/box/folders/select`, `POST /api/stage/box/files/import` and `GET /api/stage/box/evidence` each returned `403 BOX_RESTRICTED`. The owner workspace returned `{configured:true, restricted:false}`. The temporary workspace was deleted afterwards; no Box connection rows were created.
- **Gemini limits (automated):** concurrent reservation, daily/monthly/lifetime caps (20 / 200 / 1,000), UTC reset boundaries, idempotent request ids and exhausted-budget behavior are covered by tests; typecheck clean. Owner workspace budgets were configured at daily 20, monthly 200, lifetime 1,000, enabled.
- **Gemini controlled live attempt (blocked by provider):** owner login 200 → consent grant 200 → one extraction request returned `503 MODEL_UNAVAILABLE` with no completed usage; the ledger holds one `failed / provider_error` row with **0 units** and budgets remain 0/20, 0/200, 0/1,000. Direct gateway diagnostics (v1beta and v1) confirmed HTTP 404 "models/gemini-2.5-flash-lite is no longer available to new users; use models/gemini-3.5-flash-lite", even though the model still appears in the connector's model list. Live calls were switched back off, consent was withdrawn (status shows `blocked=CONSENT_REQUIRED`), and the model allowlist was **not** silently changed. Re-running the controlled extraction requires operator approval of a replacement model.
- **Scheduled discovery on the PostgreSQL worker:** the owner workspace schedule was enabled via the API with explicit consent at a 300-second interval, which queued one `discovery.scheduled` job. The embedded PG worker claimed and completed it (`status: completed, mode: scheduled`, Tavily connector configured, 0 provider calls because no discovery queries were planned), updated `last_run_at` and `next_run_at`, and queued the next run. The schedule was then disabled, which canceled the queued next run; no legacy SQLite automation was involved. The legacy `radar-daily` Sprite automation was paused afterwards (state `paused`, no next run).
- **Retention and grants:** migration `0017` applied in production; the embedded worker logged the expired auth-state purge on boot; `pr_worker` holds SELECT+DELETE on the four auth-state tables and `pr_app` holds no DELETE grant; RLS retention policies verified. Neon backup history retention verified as **6 hours**.
- **Health:** `/api/health` → 200, `runtime: "postgres"`, app/database/worker/queue all `ok`.
- **Local checks:** `npm run typecheck` clean; full Vitest suite **112 files / 544 tests passed**, including the new Box restriction, auth-retention and Gemini multi-budget suites.

**Test it yourself:** follow the [operator/judge checklist](docs/sprite-deployment-runbook.md#7-testing-checklist-operator--judge) in the runbook. Automated suites live under `tests/` (`npm test`, plus PostgreSQL integration suites documented in the [PostgreSQL production runbook](docs/postgres-production-runbook.md)).

### Hack-mas 2026 requirement map

| What the submission demonstrates | How Prospect Radar does it | Status |
|---|---|---|
| A real personal agent running on a Fly.io Sprite | Next.js app, embedded worker and durable storage on Sprite `prospect-radar`; public `http` service | **Live** |
| Box partner category: Box as a real part of the product | Box document library, folder allowlist, evidence import into profiles via the Sprites Box connector, restricted server-side to the trusted owner workspace while per-workspace OAuth is pending | **Live** for the owner workspace; other workspaces restricted with `403 BOX_RESTRICTED` |
| Connectors keep credentials outside the Sprite | Box, Tavily, Resend, Gemini calls go through the Sprites connector gateway; provider keys are not on the Sprite | **Live** |
| Live discovery with a second connector | Tavily manual and scheduled discovery with per-workspace daily/monthly caps and a usage ledger | **Live** |
| Scheduled automation on Sprites | Per-workspace discovery schedule processed by the embedded PostgreSQL worker (verified live 2026-12-31); legacy weekday 06:00 SQLite automation paused | **Live** (PG schedule); legacy automation paused |
| Durable state and honest status | Neon PostgreSQL with RLS and least-privilege roles; health endpoint; this README and the runbook state what is live, configured and not enabled | **Live** |
| Demo video, code and live link | Release video, public repository, live URL above | **Available** |
| Model-backed drafting/extraction | Gemini connector configured; consent, concurrency and 20/day / 200/month / 1,000 lifetime budget gates live; live calls disabled because the provider rejects the approved `gemini-2.5-flash-lite` model (404), replacement awaiting approval | **Configured, not enabled** |

## 16. Deployment and Operations

- **Handover and runbook:** [docs/sprite-deployment-runbook.md](docs/sprite-deployment-runbook.md) — endpoints, host layout, connector roster, feature flags, deployment steps, backup/checkpoint, verification record, pending approvals, rollback and cost notes.
- **PostgreSQL operations:** [docs/postgres-production-runbook.md](docs/postgres-production-runbook.md) — migrations, roles, RLS, backup/restore and ETL verification.
- **Platform admin:** [docs/platform-admin-break-glass.md](docs/platform-admin-break-glass.md).
- **Fallback:** the Fly Machine `prospect-radar-prod` stays stopped while the Sprite is the single writer; rolling back means stopping Sprite writes first, then starting the machine. See section 9 of the runbook.
- **Costs:** Gemini $0 (live calls disabled; the failed controlled attempt recorded 0 units); Tavily uses the existing account plan within app caps; Neon and Fly Personal are on free/credit plans. Check each billing dashboard before relying on figures.
- **Support access and retention policy:** [docs/support-access-and-retention-policy.md](docs/support-access-and-retention-policy.md).

## 17. Current Limitations

- **Other workspaces cannot use Box yet.** Because the shared connector is authorized at the platform's Box account level, it is restricted server-side to the trusted owner workspace; every other workspace gets a restricted Box page and `403 BOX_RESTRICTED` on connect, folder listing/selection, import and evidence. Public signup remains open for the rest of the product. Per-workspace Box OAuth is the next step so every customer can connect their own Box account.
- **Box upload-back, generation and approval** of tailored documents are not in the hosted PostgreSQL release; they existed only on the earlier SQLite demo build shown in the video.
- **Box delete** is not permitted through the connector. A leftover verification file (`prospect-radar-sprite-verification-mybnl7s5.txt`) in the Box `Evidence` folder needs manual deletion in Box.
- **Gemini live calls are disabled** because the provider rejects the approved `gemini-2.5-flash-lite` model as no longer available to new users (HTTP 404) and recommends `gemini-3.5-flash-lite`. The per-workspace limits (20/day, 200/month, 1,000 lifetime) are implemented and configured, but a replacement model requires operator approval before one controlled live extraction can succeed; today an extraction request returns `503 MODEL_UNAVAILABLE` with zero completed usage and zero spend.
- **Growth & Positioning** is specified and preserved in the earlier stage build, but is not editable and has no analytics in the hosted release. Pipeline/outcomes, follow-ups and opportunity assessment screens are likewise not in this release.
- **Notification emails are mocked**; only account emails are truly sent (via Resend).
- **Resend delivery status cannot be read back** through the connector; verify delivery and bounces in the Resend dashboard.
- **Tavily's connector usage endpoint lagged** observed requests; the app's own usage ledger is authoritative for caps. Check the Tavily dashboard before raising caps.
- **No self-service account deletion.** Deletion is operator-mediated after identity verification with a 7-day processing target; the support-access and retention policy is approved and published at [docs/support-access-and-retention-policy.md](docs/support-access-and-retention-policy.md). Neon's backup history/PITR window is 6 hours; longer recovery needs a plan upgrade.
- **Single-user-scale deployment.** One Sprite, one region, embedded worker; no horizontal scaling or multi-region failover. The old Fly Machine is a cold fallback only.
- **Legacy SQLite pages and APIs return 404** in the hosted release; the weekday Sprite automation retained from the earlier baseline is paused.
