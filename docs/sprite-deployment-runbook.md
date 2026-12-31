# Fly Sprite deployment and handover runbook

Status: **live (2026-12-31)**. Prospect Radar's PostgreSQL runtime is served from the Fly Sprite `prospect-radar` in the Fly Personal organization, using real Sprites connectors for Box, Gemini, Neon, Resend and Tavily. The earlier Fly Machine deployment `prospect-radar-prod` is **stopped** and kept untouched as a cold fallback. Only one writer may use the production PostgreSQL database at a time.

Related docs: [Fly production deployment](fly-production-deployment.md), [PostgreSQL production runbook](postgres-production-runbook.md), [platform admin break-glass](platform-admin-break-glass.md), [Hack-mas submission](hackmas-submission.md).

## 1. Public endpoints

| Item | Value |
|---|---|
| Main app / Sprite URL | https://prospect-radar-bkwpp.sprites.app |
| Customer sign-in | https://prospect-radar-bkwpp.sprites.app/stage/login |
| Customer sign-up | https://prospect-radar-bkwpp.sprites.app/stage/signup |
| Customer workspace | https://prospect-radar-bkwpp.sprites.app/stage/workspace |
| Password recovery | https://prospect-radar-bkwpp.sprites.app/stage/forgot-password |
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
- The old SQLite app/data from the pre-PostgreSQL Sprite is preserved only as a backup and is not an active runtime.

## 3. Sprites connectors (real, connected)

All five connectors report `match: connected` for this Sprite. Credentials stay in the Fly control plane; the gateway injects them and the Sprite never receives raw provider keys. Connector discovery and calls run server-side inside the Sprite via `sprite-env connectors find <name>` and the discovered gateway route. Connector URLs, connector IDs, provider account IDs and gateway hosts must never be printed, logged, documented or committed.

| Connector | Verified use | Limits / notes |
|---|---|---|
| **Box** | OAuth connector; root folder listing (`Drafts`, `Evidence`), approved folder selection, file listing, upload (multipart), download/import into workspace evidence | Org-level connector. Delete is **not** permitted through the connector (HTTP 403). Per-workspace OAuth is not available through the connector; workspace connections are recorded without provider tokens and still require an explicit per-workspace folder allowlist. |
| **Gemini** | Model list via connector (50 models, includes `gemini-2.5-flash-lite`) | Live paid generation is **disabled** pending operator approval; no paid calls and zero Gemini usage-ledger rows. |
| **Neon** | PostgreSQL database connector | Runtime uses the least-privilege `pr_app`/`pr_worker` roles. |
| **Resend** | Transactional send from `no-reply@theatomicshift.com` (domain `theatomicshift.com`) | Send is allowed; message list is 403 and message status retrieval by id is 401 through the connector. Delivery status read-back is therefore not available from inside the Sprite. |
| **Tavily** | Search through connector with `X-Client-Name`/`X-Client-Source: flyio-sprites`; usage endpoint returns plan/usage/limit | Approved caps: 20 requests/day, 200 requests/month, 2 queries/run, 5 results/query; weekly schedule (604800 s). |

Connector mode is enabled by `PROSPECT_RADAR_SPRITE_CONNECTORS_ENABLED=true`; when no direct provider key is present, server code uses the connector gateway and fails closed if the connector is unavailable or restricted.

## 4. Active Sprite feature flags (names only; values in Sprite service env)

- Public signup and password recovery enabled; platform admin enabled; Gemini/Tavily/Box staging enabled; live-provider and public-signup approval flags set for the recorded approvals.
- Resend is the auth email adapter (`STAGE_AUTH_EMAIL_ADAPTER=resend`), sender `no-reply@theatomicshift.com`, domain `theatomicshift.com`.
- Tavily: `TAVILY_DAILY_REQUEST_CAP=20`, `TAVILY_MONTHLY_REQUEST_CAP=200`, `TAVILY_MAX_QUERIES_PER_RUN=2`, `TAVILY_MAX_RESULTS_PER_QUERY=5`.
- Discovery and scheduled discovery enabled; worker embedded and running.
- Gemini: staging enabled, **live disabled** (`GEMINI_STAGING_LIVE_ENABLED=false`); proposed conservative model/route `gemini-2.5-flash-lite` with matching allowlists. No per-workspace budget caps approved yet.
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
2. Sign in with the owner credentials held in the local operator files (not in this repository/docs) at `/stage/login`, confirm the "Prospect Radar" workspace loads, update a field, reload and confirm it persists.
3. Open `/stage/signup` and confirm public registration is available; open `/stage/forgot-password` and confirm self-service recovery is available.
4. Open `/admin/login`, sign in with the platform admin password + TOTP code, confirm the aggregate overview loads and a customer session cannot open `/admin`.
5. Open `/stage/box`, confirm the organization Box connector is shown connected, approve a folder, and confirm files can be listed/imported into evidence. Remove the leftover verification file in Box.
6. Open `/stage/jobs`: confirm worker/discovery/scheduled flags are on, enqueue a manual discovery and confirm the job completes with provider calls and persisted opportunities within the daily/monthly caps.
7. Open `/stage/gemini`: confirm consent and budget gates are enforced and live model calls remain disabled until approved.
8. Confirm legacy routes `/overview` and `/api/auth/login` return 404 and `/workspace/overview` redirects to `/stage/workspace`.
9. Confirm the Fly Machine `prospect-radar-prod` remains stopped while the Sprite is active.

## 8. Pending approvals and blockers

| Item | Status | Needed to proceed |
|---|---|---|
| Gemini live calls | **Blocked** — live disabled, 503 `MODEL_UNAVAILABLE`, no spend | Operator approval of conservative model `gemini-2.5-flash-lite` and per-workspace budget caps (daily/monthly request units), budget configuration, then enable live flag. |
| Support access + retention policy | **Pending** — proposed settings need operator approval | Approve support-access and retention settings before finalizing activation documentation. |
| Box per-workspace OAuth | Not supported via org connector | Current flow uses the org Box connector with per-workspace folder allowlist/evidence isolation. Per-workspace OAuth would require a Box OAuth app (client credentials, redirect URI, token keyring). |
| Resend delivery read-back | Not available via connector | Send works; list/retrieve is not permitted through the connector. Use the Resend dashboard for delivery status/bounces. |
| Tavily usage endpoint lag | Observed | App ledger is authoritative for caps; verify dashboard usage before increasing caps. |
| Box test file cleanup | Manual | Delete `prospect-radar-sprite-verification-mybnl7s5.txt` from the Box `Evidence` folder manually. |
| Fly Machine fallback | Stopped intentionally | Keep stopped while Sprite writes; start only after stopping Sprite writes. |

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
| Gemini | $0 — live calls disabled, no spend. |

No paid provider calls were made during this verification (Tavily's 2 requests used the existing account plan). Confirm actual monthly totals in each billing dashboard before relying on these figures.
