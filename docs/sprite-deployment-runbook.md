# Fly Sprite deployment and handover runbook

Status: **live (2026-12-31)**. Prospect Radar's PostgreSQL runtime is served from the Fly Sprite `prospect-radar` in the Fly Personal organization, using real Sprites connectors for Box, Gemini, Neon, Resend and Tavily. The earlier Fly Machine deployment `prospect-radar-prod` is **stopped** and kept untouched as a cold fallback. Only one writer may use the production PostgreSQL database at a time.

Related docs: [Fly production deployment](fly-production-deployment.md), [PostgreSQL production runbook](postgres-production-runbook.md), [platform admin break-glass](platform-admin-break-glass.md), [Hack-mas submission](hackmas-submission.md).

## 1. Public endpoints

| Item | Value |
|---|---|
| Main app / Sprite URL | https://prospect-radar-bkwpp.sprites.app |
| Customer sign-in | https://prospect-radar-bkwpp.sprites.app/login |
| Customer sign-up | https://prospect-radar-bkwpp.sprites.app/signup |
| Customer workspace | https://prospect-radar-bkwpp.sprites.app/workspace |
| Password recovery | https://prospect-radar-bkwpp.sprites.app/forgot-password |
| Platform admin sign-in (MFA) | https://prospect-radar-bkwpp.sprites.app/admin/login |
| Health check | https://prospect-radar-bkwpp.sprites.app/api/health |

The main Sprite URL routes to the Sprite's `http` service (port `3000`). The service-specific service URL is only an internal/alternate route and must not be published.

## 2. Host layout and runtime

| Item | Value |
|---|---|
| Sprite / org | `prospect-radar` / Fly Personal organization |
| Service | `http`, port `3000`, protocol `http`, public endpoint |
| Working directory | `/home/sprite/prospect-radar/app` |
| Start command | `npm start` (Next.js production server) |
| Runtime | Node v26.10.0, npm 11.19.1; PostgreSQL runtime (Neon) |
| Worker | embedded worker in the web process; heartbeat visible at `/api/health` |
| Sprite config | `url_auth: public`, `private_access: admins`, label `app:prospect-radar`, max 2 CPUs / 2 GB RAM / 10 GB disk |
| Database | Neon PostgreSQL (same production database as the Fly deployment); runtime roles `pr_app` and `pr_worker` only |
| Fallback | Fly Machine in app `prospect-radar-prod` (stopped) |

Runtime database and provider credentials are never stored in this document or in the repository. PostgreSQL runtime URLs and operator-only credentials live only in Fly/Sprite service secrets and the local, git-ignored `.env.production.local`. Platform admin MFA material lives only in the local, git-ignored `.env.admin-mfa.local.json`.

No provider API keys (`RESEND_API_KEY`, `TAVILY_API_KEY`, `GEMINI_API_KEY`, `BOX_CLIENT_SECRET`) are present on the Sprite. The migration/owner database URL is not present on the Sprite either.

### Single-writer rule

- The Fly Machine is stopped. Confirm it is stopped before starting or restarting the Sprite writer.
- Do not run the Fly Machine and the Sprite as simultaneous writers to the same PostgreSQL database.
- The old SQLite app/data from the pre-PostgreSQL Sprite is preserved only as an archive and is not an active runtime. The current application contains no SQLite code path or fallback.

## 3. Sprites connectors (real, connected)

All five connectors report `match: connected` for this Sprite. Credentials stay in the Fly control plane; the gateway injects them and the Sprite never receives raw provider keys. Connector discovery and calls run server-side inside the Sprite via `sprite-env connectors find <name>` and the discovered gateway route. Connector URLs, connector IDs, provider account IDs and gateway hosts must never be printed, logged, documented or committed.

| Connector | Verified use | Limits / notes |
|---|---|---|
| **Box** | OAuth connector; root folder listing (`Drafts`, `Evidence`), approved folder selection, file listing, upload (multipart), download/import into workspace evidence | Org-level connector. **Restricted server-side to the trusted owner workspace allowlist** (`BOX_SHARED_CONNECTOR_WORKSPACE_IDS`, comma-separated workspace UUIDs; fail-closed when empty). Trusted workspaces keep this shared connector. Customer workspaces use their own Box OAuth only when the separate Box OAuth app and token keyring are configured; otherwise they see the restricted state and `403 BOX_RESTRICTED`. Delete is **not** permitted through the connector (HTTP 403). Shared-connector connections are recorded without provider tokens; personal OAuth connections store encrypted tokens and still require an explicit per-workspace folder allowlist. |
| **Gemini** | Model list via connector (includes `gemini-2.5-flash-lite`) | Live generation is **disabled**. The approved model `gemini-2.5-flash-lite` returns HTTP 404 "no longer available to new users" (provider recommends `gemini-3.5-flash-lite`), so the one controlled attempt recorded a failed 0-unit ledger row and no completed usage. Consent, concurrency and per-workspace limits (20/day, 200/month, 1,000 lifetime) are implemented and configured. A replacement model requires operator approval. |
| **Neon** | PostgreSQL database connector | Runtime uses the least-privilege `pr_app`/`pr_worker` roles. |
| **Resend** | Transactional send from `no-reply@theatomicshift.com` (domain `theatomicshift.com`) | Send is allowed; message list is 403 and message status retrieval by id is 401 through the connector. Delivery status read-back is therefore not available from inside the Sprite. |
| **Tavily** | Search through connector with `X-Client-Name`/`X-Client-Source: flyio-sprites`; usage endpoint returns plan/usage/limit | Approved caps: 20 requests/day, 200 requests/month, 2 queries/run, 5 results/query; weekly schedule (604800 s). |

Connector mode is enabled by `PROSPECT_RADAR_SPRITE_CONNECTORS_ENABLED=true`; when no direct provider key is present, server code uses the connector gateway and fails closed if the connector is unavailable or restricted. This switch applies to app-managed services; Box selection is resolved per workspace so the shared Box connector cannot act as a fallback for a customer workspace.

## 4. Active Sprite feature flags (names only; values in Sprite service env)

- Public signup and password recovery enabled; platform admin enabled; Gemini/Tavily/Box staging enabled; live-provider and public-signup approval flags set for the recorded approvals.
- Resend is the auth email adapter (`STAGE_AUTH_EMAIL_ADAPTER=resend`), sender `no-reply@theatomicshift.com`, domain `theatomicshift.com`.
- Tavily: `TAVILY_DAILY_REQUEST_CAP=20`, `TAVILY_MONTHLY_REQUEST_CAP=200`, `TAVILY_MAX_QUERIES_PER_RUN=2`, `TAVILY_MAX_RESULTS_PER_QUERY=5`.
- Discovery and scheduled discovery enabled; worker embedded and running.
- Gemini: staging enabled, **live disabled** (`GEMINI_STAGING_LIVE_ENABLED=false`); approved model/route `gemini-2.5-flash-lite` with matching allowlists (unchanged pending operator approval of a replacement). Per-workspace budgets enforced: daily 20, monthly 200, lifetime 1,000, UTC calendar resets (`gemini_budgets` rows per workspace/provider/period; migration `0017`).
- Box: `BOX_SHARED_CONNECTOR_WORKSPACE_IDS` lists the trusted owner workspace UUID(s); empty = all shared-connector Box access restricted.
- Retention: embedded worker runs `purgeExpiredAuthState` every 6 hours (sessions/auth tokens/platform admin sessions expired >30 days; Box OAuth state expired/consumed >1 day). Only `pr_worker` has SELECT+DELETE on those four tables; `pr_app` has no DELETE.
- The Sprite service env is the source of truth for the Sprite deployment; the local `.env.production.local` intentionally does not carry provider keys or these Sprite overrides.

## 5. Operations

```powershell
# Sprite identity / config (do not print env values)
fly sprites info -s prospect-radar -o personal
fly sprites services status http -s prospect-radar -o personal
fly sprites services list -s prospect-radar -o personal

# Logs without streaming; never paste raw logs containing addresses/ids into shared docs
fly sprites services logs http -s prospect-radar -o personal --no-tail

# Restart the web service
fly sprites services restart http -s prospect-radar -o personal

# Health
Invoke-WebRequest -Uri 'https://prospect-radar-bkwpp.sprites.app/api/health' -UseBasicParsing
```

### Deploying a code update without exposing secrets

From the repository, upload changed source files into `/home/sprite/prospect-radar/app`, then rebuild and restart. Example pattern using stdin (avoids command-line length limits):

```powershell
$b = [Convert]::ToBase64String([IO.File]::ReadAllBytes("src\modules\discovery\planner.ts"))
$b | fly sprites exec --stdin -s prospect-radar -o personal -- bash -lc "base64 -d > /home/sprite/prospect-radar/app/src/modules/discovery/planner.ts && cd /home/sprite/prospect-radar/app && NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 npm run build"
fly sprites services restart http -s prospect-radar -o personal
```

Never upload `.env*`, local databases, `node_modules`, `.next` or `.git` from the workstation. Do not print service env values, connector discovery output or logs containing personal data.

### Backups and checkpoints

- The pre-PostgreSQL Sprite backup (old SQLite data and application archive) and the current Sprite checkpoint `v1` are retained for recovery. PostgreSQL data is backed up/restored via Neon, not via Sprite filesystem checkpoints.
- Create a new Sprite checkpoint before risky host-level changes:

```powershell
fly sprites checkpoint create -s prospect-radar -o personal --comment "Prospect Radar verified baseline"
```

## 6. Live verification record — 2026-12-31 (UTC)

> These records predate the Field Desk upgrade. Where they mention `/stage/*` URLs, those addresses now redirect to the canonical `/workspace/*` pages and the current API routes use `/api/*`. The records are retained as deployment history, not as current route instructions.

All checks below were run from the operator workstation against the public Sprite URL and, for connector calls, from inside the Sprite. Test workspace/user data was removed afterwards; the production database contains the original owner workspace and platform admin only. No IDs, tokens, cookies, gateway URLs or provider responses are recorded here.

### Host, auth and isolation

- `GET /api/health` → HTTP 200, `runtime: "postgres"`, `app/database/worker/queue: ok`, heartbeat age 1–3 s (rechecked after rebuild and cleanup).
- `/stage/login`, `/stage/signup`, `/admin/login` → 200. `/workspace/overview` → 307 to `/stage/workspace`; legacy `/overview` and `/api/auth/login` → 404. Unauthenticated `/api/stage/workspace` and `/api/admin/overview` → 401.
- Existing owner sign-in → 200; workspace loaded as "Prospect Radar"; same-origin workspace rename → 200. Admin sign-in with password + TOTP → 200 `role=platform_owner`; admin overview → 200 aggregate data; wrong MFA → 401. Customer session denied admin (401); admin session denied stage (401).
- Public signup → 200, verified owner workspace created distinct from the existing owner workspace; active verification token issued; verify-email endpoint → 200; forgot-password → 200 with reset token issued; reset-password endpoint → 200. Old password rejected (401); new password login → 200.
- New customer workspace distinct from the owner workspace; forged `workspaceId` in a track payload → 422; old password login denied after reset.
- Service logs contained one expected `platform_admin_login_failure` (`bad_totp`) from the wrong-MFA check and no `stage_auth_email_failed` events.

### Resend (real connector, live send)

- Signup and forgot-password dispatched real auth messages through the Resend connector with no failure log events. The connector does not permit listing/reading messages (list 403, retrieve 401), so the raw email links cannot be read back from the shared Resend account.
- To exercise the verification and reset endpoints, the operator provisioned single-use test tokens directly for the temporary test user after the real signup/reset requests, then consumed them via the public endpoints. This is a test-method note, not a production flow.
- Direct connector live send: `POST /emails` from `no-reply@theatomicshift.com` → HTTP 200 with message id. Delivery status read-back via `GET /emails/<id>` is not available through the connector (401).
- Two test emails were sent to the operator's `+pr-sprite-<timestamp>` Outlook alias.

### Box (real connector, live read/upload/import)

- Workspace Box connect → 201, returns `/stage/box?box=connected`; connection saved as `connected`; database row stores no provider token, no refresh token and no provider email (`token_key_id=connector`).
- Root folder listing → 200 (`Drafts`, `Evidence`); `Evidence` approved for the workspace; folder listing → 200.
- Connector upload of a unique text verification file into `Evidence` → HTTP 201 (saved, 116 bytes).
- Stage file import → HTTP 200, file indexed, 1 evidence item created; evidence listing and database rows matched; parsed text matched the verification content.
- Connector delete of the test file → HTTP 403 (delete is outside the connector's permitted operations). **The file `prospect-radar-sprite-verification-mybnl7s5.txt` remains in the Box `Evidence` folder and can be deleted manually in Box.** No other Box files were touched.

### Tavily (real connector, live discovery + schedule)

- Usage endpoint before discovery: plan Researcher, plan usage 8, plan limit 1000.
- Manual discovery job (owner consent + active career track) completed: `providerConfigured=true`, `queries=1`, `providerCalls=1`, `created=5`, `budgetExhausted=false`. Five real "product engineer London" job results were persisted as opportunities.
- Schedule enabled with explicit consent and `intervalSeconds=604800` (weekly); schedule without consent → 422. The queued scheduled job was made due by the operator and processed via the tenant tick: completed in `mode=scheduled`, `queries=1`, `providerCalls=1`, `updated=5`; `lastRunAt` set, `nextRunAt` ~7 days ahead, and the next scheduled job queued for the future.
- `usage_ledger` recorded exactly 2 completed Tavily request units (1 per run), within the 20/day and 200/month caps; no failed or reserved leftovers.
- **Observation:** the Tavily connector `/usage` endpoint still reported plan usage 8 after the two connector-backed searches (rechecked later). Usage reporting via that endpoint appears delayed or attributed differently from the connector's search path; the app's per-workspace ledger enforced and recorded the requests. Check the Tavily dashboard before raising caps.

### Gemini

- Connector model list → 200, 50 models, includes `gemini-2.5-flash-lite`.
- Workspace consent flow: status `CONSENT_REQUIRED` → grant → `BUDGET_NOT_CONFIGURED` → extraction attempt returned HTTP 503 `MODEL_UNAVAILABLE` because live calls are disabled (zero provider calls) → consent withdrawn → `CONSENT_REQUIRED`. Usage ledger has zero Gemini rows. **No live Gemini call or spend occurred.**

### Regression fixed during verification

- Discovery planned zero queries for a stage career track because the planner read legacy keys (`roles/titles/keywords`) while the track schema stores `targetRoles`. Fixed `src/modules/discovery/planner.ts` to include `targetRoles` for career tracks and added `tests/unit/career-plan.test.ts` coverage. The Sprite was rebuilt and restarted with the fix before the successful discovery runs.

### Cleanup

- Temporary test workspace/user, its evidence, Box connection, schedule, jobs, usage rows and auth tokens were deleted after verification (database verified: 1 user, 1 workspace, 1 platform admin remaining).
- Temporary local files containing test credentials/state and the Sprite service JSON were deleted. Temporary remote probe scripts were deleted.
- The Box verification file remains (connector delete not allowed) and should be removed manually in Box.

## 7. Testing checklist (operator / judge)

1. Open https://prospect-radar-bkwpp.sprites.app and confirm the sign-in page loads; confirm `GET /api/health` returns 200 with all four checks `ok`.
2. Sign in with the owner credentials held in the local operator files (not in this repository/docs) at `/login`, confirm the workspace overview loads, update a field, reload and confirm it persists.
3. Open `/signup` and confirm public registration is available; open `/forgot-password` and confirm self-service recovery is available.
4. Open `/admin/login`, sign in with the platform admin password + TOTP code, confirm the aggregate overview loads and a customer session cannot open `/admin`.
5. In the trusted owner workspace, open `/workspace/box`, confirm the organization Box connector is shown connected, approve a folder, and confirm files can be listed/imported into evidence. In a non-trusted workspace, confirm `/workspace/box` uses personal OAuth when the Box OAuth app and token keyring are configured. If personal OAuth is not configured, confirm it shows the restricted panel and Box API calls return `403 BOX_RESTRICTED`.
6. Open `/workspace/jobs`: confirm worker/discovery/scheduled flags are on, enqueue a manual discovery and confirm the job completes with provider calls and persisted opportunities within the daily/monthly caps.
7. Open `/workspace/profile` and find the Gemini-assisted profile extraction panel: confirm consent and the 20/day, 200/month, 1,000 lifetime budget gates are shown and enforced, and live model calls remain disabled pending operator approval of a usable model (an extraction returns `503 MODEL_UNAVAILABLE` with zero completed usage).
8. Confirm a legacy page such as `/stage/profile` redirects to `/workspace/profile`; old SQLite APIs are not mounted.
9. Confirm the Fly Machine `prospect-radar-prod` remains stopped while the Sprite is active.

## 8. Pending approvals and blockers

| Item | Status | Needed to proceed |
|---|---|---|
| Gemini live calls | **Blocked by provider** — limits configured and verified (20/day, 200/month, 1,000 lifetime); live disabled, 503 `MODEL_UNAVAILABLE`, 0 completed units, no spend | **Operator decision needed on a replacement model.** `gemini-2.5-flash-lite` returns HTTP 404 "no longer available to new users"; provider recommends `gemini-3.5-flash-lite` (other listed flash-lite IDs include `gemini-3.1-flash-lite`, `gemini-flash-lite-latest`). After approval: update `GEMINI_STAGING_ALLOWED_MODELS`, `PROSPECT_RADAR_GEMINI_MODEL`, `GEMINI_STAGING_ALLOWED_ROUTE_PATHS` and `PROSPECT_RADAR_GEMINI_GENERATE_PATH`, set `GEMINI_STAGING_LIVE_ENABLED=true`, then run exactly one controlled extraction (consent → extract → verify 201 + ledger completed 1 + remaining 19/199/999 → reject facts → withdraw consent). |
| Support access + retention policy | **Approved and in effect (2026-12-31)** — see [support-access-and-retention-policy.md](support-access-and-retention-policy.md) | Aggregate/metadata-only admin overview; customer content only with explicit written consent, reason-scoped, time-boxed ≤24 h, all access logged; admin audit 12 months; service logs 30 days; expired sessions/auth tokens purged 6-hourly once past 30 days after expiry; Box OAuth state purged 1 day after expiry/consumption; Neon backup history retention **6 hours verified** (longer recovery needs plan upgrade); identity-verified deletion requests processed within 7 days; disconnecting Box keeps imported evidence and never deletes Box files. |
| Box cross-customer isolation | **Protected** — the shared connector is restricted server-side to the trusted workspace allowlist and is never a fallback for customer workspaces. Per-workspace Box OAuth is implemented and selected for non-allowlisted workspaces when configured. | To activate customer Box connections in production, create the Box OAuth app and set `BOX_CLIENT_ID`, `BOX_CLIENT_SECRET`, `BOX_OAUTH_REDIRECT_URI`, `BOX_OAUTH_SCOPES`, `BOX_TOKEN_ENCRYPTION_KEYS` and `BOX_TOKEN_ENCRYPTION_ACTIVE_KEY_ID`. Until then, non-trusted workspaces show the restricted state and continue with manual entry. See [integration-ownership.md](integration-ownership.md). |
| Box upload-back of approved documents | Not implemented | The workspace now supports draft generation, revision saving and approval, but approved documents are not uploaded back to Box. |
| Resend delivery read-back | Not available via connector | Send works; list/retrieve is not permitted through the connector. Manual check: Resend dashboard → Emails/Logs → filter sender `no-reply@theatomicshift.com` and the operator alias for today's verification/reset sends; confirm Delivered with no bounces. |
| Tavily usage endpoint lag | Observed | App ledger is authoritative for caps; verify dashboard usage before increasing caps. |
| Box test file cleanup | Manual | Delete `prospect-radar-sprite-verification-mybnl7s5.txt` from the Box `Evidence` folder manually: Box → All Files → Evidence → select file → Delete (or Move to trash). Connector delete returns 403. |
| Fly Machine fallback | Stopped intentionally | Keep stopped while Sprite writes; start only after stopping Sprite writes. Re-checked 2026-12-31: still `stopped`. |
| Legacy `radar-daily` Sprite automation | **Paused** (no next run) | Obsolete weekday SQLite cycle; PostgreSQL workspace scheduling verified live. Resume only for a deliberate rollback to the old SQLite baseline. |

## 9. Rollback / fallback to the Fly Machine

1. Stop Sprite writes first: `fly sprites services stop http -s prospect-radar -o personal`. Confirm no Sprite request path can write.
2. Start the existing Fly Machine: `fly machine start <machine-id> -a prospect-radar-prod` (confirm its id with `fly machine list -a prospect-radar-prod`).
3. Verify `https://prospect-radar-prod.fly.dev/api/health` returns 200 with app/database/worker/queue `ok`, then sign in there.
4. Keep the Sprite stopped until the fallback decision is reversed. Never run both writers against the same PostgreSQL database and never merge divergent data.
5. The fallback Fly image predates the Sprite connector transports and the planner `targetRoles` fix; credentials are direct env/Fly secrets on that host. Follow [fly-production-deployment.md](fly-production-deployment.md) for its flags.

The Sprite's pre-PostgreSQL checkpoint/backups are for filesystem/host recovery only; PostgreSQL data recovery uses Neon (see [postgres-production-runbook.md](postgres-production-runbook.md)).

## 10. Cost notes (verify in billing dashboards)

| Item | Notes |
|---|---|
| Fly Personal organization | Free plan with card on file and a monthly usage credit; the Sprite's CPU/RAM usage counts against Fly org usage (check the Fly billing dashboard for the current cycle). |
| Neon (Vercel-managed) | Free plan, $0/month (light single-customer load); upgrade optional if longer retention/PITR is needed. |
| Resend | Existing account/domain; free-tier sending; no new paid plan purchased. |
| Tavily | Existing Researcher plan (1000 monthly request cap on the account); approved app caps 20/day, 200/month keep spend bounded. |
| Box | Existing account via connector; no new paid services purchased. |
| Gemini | $0 — live calls disabled; the one controlled failed attempt recorded 0 units, no spend. |

No paid provider calls were made during this verification (Tavily's earlier 2 requests used the existing account plan; the follow-up scheduled run planned 0 queries and made 0 provider calls). Confirm actual monthly totals in each billing dashboard before relying on these figures.

## 11. Follow-up verification record — 2026-12-31 (UTC)

Second live pass from the operator workstation against https://prospect-radar-bkwpp.sprites.app. Temporary users/workspaces were removed afterwards; the database returned to its baseline (1 user, 1 workspace, 1 platform admin). No IDs, tokens, cookies or internal URLs are recorded here.

### Host state

- `GET /api/health` → 200, `runtime: "postgres"`, all checks ok.
- Sprite `http` service → running, always-on restart, public route on port 3000.
- Fly Machine `prospect-radar-prod` (lhr) → **stopped** (re-checked).
- Feature flags in service env: `GEMINI_STAGING_LIVE_ENABLED=false`, Gemini model/route `gemini-2.5-flash-lite`, Tavily caps 20/day + 200/month + 2 queries/run + 5 results/query, Resend adapter/sender/domain configured, connectors enabled, public-signup/admin/live-provider approvals set.
- Temp-file probe against the Gemini connector: model list → 200, **75 models**, both `gemini-3.1-flash-lite` and `gemini-2.5-flash-lite` available (earlier 50-model count is superseded).

### End-to-end live checks (49/49 passed)

- **Signup / verification (workspaces A and B):** signup → 200, workspace created unverified, verification token issued, verify-email → 200, replay → 400, DB shows verified=true, login → 200, workspace loads with matching name.
- **Password recovery:** forgot-password → 200 with reset token issued, reset-password → 200, replay → 400, old password → 401, new password login → 200.
- **Tenant boundary:** forged `workspaceId` in a track PUT → 422.
- **Box (real connector):** A and B connect → 201 each with distinct connection rows (no provider tokens); A root listing → 200 (2 folders); A selects `Evidence` → 200; list → 200 (1 file); root listing after allowlist → 403 `BOX_RESTRICTED`; import → 200, evidence visible. **Isolation finding:** B's root listing sees the same `Evidence` folder, B selects it → 200, B lists the same file → 200, B imports it → 200 — i.e. the shared organization Box account gives no cross-customer isolation at the Box-account level. App-level scoping holds: B using A's connection for list/evidence/import → 404; evidence rows are separate per workspace; B disconnect → 200 while A stays connected and can still list.
- **Admin:** password + TOTP login → 200 `role=platform_owner`; overview → 200 (3 top-level aggregate keys); audit → 200; customer session on admin → 401; admin session on stage → 401; wrong TOTP → 401.
- **Resend:** 2 verification emails + 1 reset email dispatched for the temporary users; service logs show 0 `stage_auth_email_failed` events. Two expected `platform_admin_login_failure`/`bad_totp` events came from the wrong-TOTP check.
- **Post-test DB state:** `usage_ledger` Gemini rows 0 (units 0), `gemini_budgets` 0, `box_connections` 0, `box_folders` 0, orphan `auth_tokens` 0, `notification_outbox` 0; baseline 1/1/1 restored.

### Resend limitation (unchanged)

Resend dashboard access is not available from the operator workstation environment (browser remote debugging unavailable), and the connector still does not permit listing or retrieving messages. Delivery must be confirmed manually in the Resend dashboard (see the pending approvals table).

### Documentation updates from this pass

- README rewritten as the product story with live/configured/not-enabled status, Box and Sprites sections, integration table, architecture, journey and limitations.
- Fresh screenshots captured from the live app into `screenshots/live-*.png` (public auth pages, admin login, owner workspace pages). `screenshots/live-box.png` is intentionally not used: its on-page copy about not using a shared platform Box token does not match the shared organization connector behaviour verified above. Earlier `screenshots/slice*.png` and `screenshots/postgres-*.png` are stale and not linked.
- [Hack-mas submission](hackmas-submission.md) corrected to separate the current PostgreSQL live build from the earlier SQLite baseline shown in the demo video, and to drop upload-back/approval claims for the hosted release.
- `SLICE_PROGRESS.md`: older entries redacted to remove a personal email address and workspace UUIDs, and a new follow-up entry appended.

### Cleanup

- Temporary verification scripts and probe files on the workstation were deleted; no temporary files were left on the Sprite.
- The Box verification file `prospect-radar-sprite-verification-mybnl7s5.txt` (116 bytes) remains in the Box `Evidence` folder because connector delete is not permitted; remove it manually in Box.

## 12. Hardening follow-up verification — 2026-12-31 (UTC, later pass)

Third live pass covering the approved hardening follow-up. Temporary workspaces/users/schedules created for the checks were cleaned up; no IDs, tokens, cookies, gateway URLs or provider IDs are recorded here.

### Box shared-connector restriction

- **Deployment:** code deployed to the Sprite, build succeeded; service env now includes `BOX_SHARED_CONNECTOR_WORKSPACE_IDS` (trusted owner workspace only; value not recorded here).
- **Automated:** `tests/integration/box-connector-restriction.test.ts` covers a second workspace receiving `configured:false, restricted:true, connections:[]`, `403 BOX_RESTRICTED` on connect/folders/select/import/evidence, owner's connection ID being unusable, disconnect still allowed, and local-OAuth providers unaffected.
- **Live two-workspace check:** a temporary second customer workspace was created and signed in (login 200). `GET /api/stage/box` → 200 `{configured:false, restricted:true, connections:[]}`; `POST /api/stage/box/connect` → `403 BOX_RESTRICTED`; `GET /api/stage/box/folders` → `403 BOX_RESTRICTED`; `POST /api/stage/box/folders/select` → `403 BOX_RESTRICTED`; `POST /api/stage/box/files/import` → `403 BOX_RESTRICTED`; `GET /api/stage/box/evidence` → `403 BOX_RESTRICTED`. Owner workspace: `GET /api/stage/box` → 200 `{configured:true, restricted:false, connections:0}`. Both signed out; temporary workspace/user deleted; no Box connection rows created.

### Gemini budgets and controlled live attempt

- **Migration `0017`** applied to production (`gemini_budgets` primary key now `(workspace_id, provider, period)`; paired retention SELECT/DELETE policies on sessions, auth_tokens, platform_admin_sessions, box_oauth_states). Production grants verified: `pr_worker` has SELECT+DELETE on those four tables, `pr_app` has no DELETE.
- **Budgets configured** for the owner workspace: daily 20, monthly 200, lifetime 1,000, enabled.
- **Controlled live attempt:** owner login 200 → Gemini status 200 (`featureEnabled=true, liveEnabled=true, consent=null, blocked=CONSENT_REQUIRED`) → consent grant 200 → one extraction POST returned **503 `MODEL_UNAVAILABLE`** ("The model did not complete the request. No completed usage was recorded."). Ledger afterwards: 1 `failed / provider_error` row with **0 actual units**; budgets 0/20, 0/200, 0/1,000. Consent withdrawn (200, status `withdrawn`, blocked `CONSENT_REQUIRED`) and logout 200.
- **Provider diagnostics (direct from Sprite, gateway URL not recorded):** `v1beta` and `v1` `generateContent` for `gemini-2.5-flash-lite` both returned **HTTP 404** with message "This model models/gemini-2.5-flash-lite is no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite…"; same 404 with and without the `model` field in the body. Model list still shows `gemini-flash-lite-latest, gemini-2.5-flash-lite, gemini-3.1-flash-lite-preview, gemini-3.1-flash-lite, gemini-3.1-flash-lite-image, gemini-3.5-flash-lite, gemini-3.8-flash-lite-tts` on v1beta (v1 subset without preview/tts). The allowlist/model was **not** changed; `GEMINI_STAGING_LIVE_ENABLED` was returned to `false`.
- **Local tests:** full suite `112 files / 544 tests passed`; `npm run typecheck` clean. Includes concurrent reservation, daily/monthly/lifetime cap, UTC reset, exhausted-budget, consent and retention-sweep tests.

### Scheduled discovery and legacy automation

- **PG worker path verified:** owner schedule enabled via `PATCH /api/stage/schedules` with `consent:true`, `intervalSeconds:300` → one queued `discovery.scheduled` job. The job was made due by the operator so the embedded worker claimed it immediately. Worker result: `state=completed`, `status=completed`, `mode=scheduled`, `provider=tavily`, `providerConfigured=true`, `providerCalls=0`, `queries=0`, `created=0`, `updated=0`, `skipped=0`, `budgetExhausted=false` (no discovery queries were planned). Worker updated `last_run_at`, advanced `next_run_at` and queued the next run. Schedule then disabled via API → `enabled=false, consent=false`, queued next job marked `canceled / SCHEDULE_DISABLED`; final job states: 1 completed, 1 canceled. No legacy SQLite automation was involved.
- **Legacy `radar-daily` automation:** paused (`fly sprites automations pause`, state `paused`, next run blank; last run 2026-12-31T05:00:06Z exit 0). Definition kept for rollback.
- **Fallback:** Fly Machine `prospect-radar-prod` still `stopped`.

### Retention and health

- Worker logged the expired auth-state purge on boot (0 rows). Neon backup history retention verified via Neon connector: 6 hours (`history_retention_seconds: 21600`, PG 18).
- `GET /api/health` → 200, `runtime: "postgres"`, app/database/worker/queue all `ok` (observed 2026-12-31T17:05:28Z; final check also ok after automation pause).

### Final database state after this pass

- Users 2 / workspaces 2: the owner account plus one additional verified user with a "Personal workspace" created through public signup earlier the same day (not created by this pass; left intact). Platform admin 1 (owner).
- Box: 0 connections, 0 imported files. Schedule: 1 disabled row (revision 2, consent false, last run recorded). Jobs: 1 completed + 1 canceled scheduled discovery. Gemini budgets: 3 enabled rows (20/200/1000). Usage ledger: 1 failed/provider_error Gemini row with 0 units.
- Manual items still open for the operator: Resend dashboard delivery check; delete leftover `prospect-radar-sprite-verification-mybnl7s5.txt` in Box; choose whether to approve a replacement Gemini model.
