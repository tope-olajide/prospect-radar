> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Hack-mas Sprite Migration and Box Readiness Tasks

**Status:** Approved — implementation in progress  
**Review ID:** spec-tasks-review  
**Inputs:** [requirements.md](requirements.md), [plan.md](plan.md), [design.md](design.md)

These tasks are ordered. Each task is intentionally small enough to verify. No code, production configuration, data, or billing changes are made before this review is approved.

## Stage 0 — Human-owned prerequisites

### S0-1 — Fund the Sprites organization

- **Status:** Complete — 2026-12-30. `fly sprites list -o personal` exited successfully. The owner confirmed active Sprites storage credit and volume snapshot credit in the personal organization.
- **Owner:** Human.
- **Action:** Use the owner's personal Fly organization, where the payment method is already active, and confirm `fly sprites list -o personal` succeeds. Do not use the shared `temitope-olajide-930` organization as the Sprite target without adding its own payment method.
- **Done when:** The personal organization can list or create Sprites.
- **Blocked by:** None.

### S0-2 — Authorize connectors for the named Sprite

- **Status:** Complete — 2026-12-30. `prospect-radar` was created in the personal organization and both connectors resolve from inside it. The Box access policy matches name prefix `prospect-radar` and a live root listing succeeded with zero entries. A live Tavily search returned one result. No provider keys were placed in the Sprite.
- **Owner:** Human.
- **Action:** Authorize Box, Tavily, and optionally Gemini/GitHub for the `prospect-radar` Sprite or its narrow label scope. Use a dedicated Box test workspace/folder where possible.
- **Done when:** The connector state is verified inside the Sprite, not merely in the dashboard.
- **Do not:** Put provider keys in `.env`, source, the Sprite, the browser, or the conversation.

### S0-3 — Prepare the demo account and folder

- **Status:** Complete — 2026-12-30. The dedicated demo owner `demo-owner` and labelled `Demo — Sample Data` workspace were created. Box consent is scoped to the approved root/Evidence/Drafts folder IDs with an app-level allowlist; the Sprite grant itself remains broad and is named for this Sprite.
- **Owner:** Human.
- **Action:** Choose the demo login and prepare a Box folder containing only sample professional documents.
- **Done when:** The folder is identified and access is scoped to the selected Sprite.
- **Blocked by:** S0-2.

## Stage 1 — Sprite-safe runtime foundation

### S1-1 — Abstract the durable root

- **Status:** Complete — 2026-12-30. `PROSPECT_RADAR_DURABLE_ROOT` is validated and covered by tests; both the Fly default and the Sprite path work.
- **Files:** `src/lib/config.ts`, `src/integrations/fly/runtime.ts`, related tests.
- **Change:** Add `PROSPECT_RADAR_DURABLE_ROOT` with default `/data`; replace the hardcoded `/data/` assumptions; retain `PROSPECT_RADAR_DATA_DIR`.
- **Tests:** Accept Fly and Sprite paths; reject traversal, malformed paths, and textual prefix lookalikes.
- **Done when:** The existing Fly configuration remains valid and a Sprite path under `/home/sprite` validates.

### S1-2 — Add a database backup utility

- **Status:** Complete — 2026-12-30. The backup utility uses the SQLite backup API, runs integrity checks, reports counts and checksums, and passed a restore-and-validation test; a production backup was taken and verified on the Sprite.
- **Files:** new utility under `scripts/`, with tests.
- **Change:** Create a consistent SQLite backup, run an integrity check, print critical row counts and a checksum, and never print secrets or row contents.
- **Done when:** It works against a copied test database and a backup can be restored in a scratch test.

### S1-3 — Produce the Sprite deployment runbook

- **Status:** Complete — 2026-12-30. The runbook includes the validated CLI forms for provisioning, services, file transfer, backup, migration, automation, recovery, and redacted evidence.
- **Files:** new operator runbook under `docs/`, linked from the plan.
- **Change:** Document Node 22, the native dependencies, the directory layout, service port, environment variable names, build/restart steps, and a redacted verification log template.
- **Done when:** An operator can provision, update, back up, restart, and roll back without inventing commands.
- **Constraint:** No secret values or private links in the runbook.

## Stage 2 — Truthful readiness view

### S2-1 — Build the readiness service

- **Files:** `src/modules/runtime/readiness.ts`, tests.
- **Change:** Return runtime kind/source, storage state, embedded-worker configuration and last activity, connector states, and last scheduled discovery.
- **Rules:** Runtime kind comes from explicit environment values; no secrets, paths, connector URLs, or raw errors cross the API boundary.
- **Done when:** Unit tests cover ready, setup, restricted, reauthorization, unavailable, and unknown states.

### S2-2 — Allow connector health for a subset of providers

- **Files:** `src/integrations/gateway/index.ts`, tests.
- **Change:** Add an optional provider list to health discovery while preserving the all-provider default.
- **Done when:** Readiness requests only Box, Tavily, Gemini, and GitHub; the existing settings health response remains compatible.

### S2-3 — Add the readiness endpoint

- **Status:** Complete — 2026-12-30. The authenticated no-store endpoint and its redaction tests pass.
- **Files:** new `src/app/api/runtime/readiness/route.ts`, tests.
- **Change:** Authenticate with the workspace session, return the normalized readiness object, and disable caching.
- **Done when:** An unauthenticated request is refused and no sensitive field appears in the serialized response.

### S2-4 — Add the readiness card

- **Status:** Complete — 2026-12-30. Overview and Settings render the same live readiness model with required/optional labels.
- **Files:** workspace Overview and Settings pages plus a small presentational component.
- **Change:** Show Judge-visible runtime, durable storage, worker activity, Box/Tavily required states, optional connectors, and the latest scheduled discovery result.
- **Done when:** Each state is distinguishable without interpreting a green environment badge; the layout is accessible at mobile width.

## Stage 3 — Traceable run receipts

### S3-1 — Aggregate receipts from existing records

- **Status:** Complete — 2026-12-30. The scoped aggregator reads existing records only; tests cover full/fixture flows, failed/uncertain uploads, missing Box evidence, and raw-error redaction.
- **Files:** new `src/modules/runs/receipts.ts`, tests.
- **Change:** Build a scoped receipt from runs, steps, provider contributions, evidence, generated documents, approvals, and Box upload records.
- **Rules:** No new audit database; omit relations that cannot be proven. Preserve fixture labels and Box versions.
- **Done when:** Tests cover a full flow, a fixture flow, a failed upload, a missing Box relation, and redaction of raw provider errors/links.

### S3-2 — Add the scoped receipt API

- **Status:** Complete — 2026-12-30. Unauthenticated and cross-workspace access tests pass.
- **Files:** new `src/app/api/runs/[id]/receipt/route.ts`, tests.
- **Change:** Enforce workspace/session ownership and return only the typed receipt fields.
- **Done when:** A run from another workspace or an unauthenticated session cannot be read.

### S3-3 — Surface receipts in the UI

- **Status:** Complete — 2026-12-30. A dedicated receipt page is linked from readiness, scan progress, and Agent Activity. Opportunity detail shares the same API and page.
- **Files:** Agent Activity and scan/opportunity detail views.
- **Change:** Add a readable receipt showing provider contributions → Box evidence version → draft/revision → approval → upload. Do not expose signed links or raw logs.
- **Done when:** A user can trace one live flow and one no-Box-output flow honestly.

## Stage 4 — Real scheduled discovery

### S4-1 — Add the bounded radar-cycle command

- **Status:** Complete — 2026-12-30. `npm run radar-cycle` is wired and tests cover local-date idempotency, bounded draining, inactive tracks, and safe skip codes.
- **Files:** new `src/jobs/radar-cycle.ts`, package script, tests.
- **Change:** Open the configured database, find active tracks, queue daily discovery with a timezone-aware `automation:<name>:<date>` idempotency key, and drain a bounded number of jobs through the existing shared worker.
- **Done when:** The same day/track does not queue duplicate scans; a new local date does; procedure is safe with the existing leases.

### S4-2 — Prove the single-worker behaviour

- **Status:** Complete — 2026-12-30. Worker recovery tests now prove a second claimant cannot take a live lease, and stale owners cannot complete after takeover.
- **Files:** worker/store tests.
- **Change:** Add a concurrency test proving two claim attempts cannot both own the same due job. Reuse lease/fencing checks; do not create a second polling worker.
- **Done when:** The test reliably passes and the scheduled command can run while the embedded worker is active without duplicate processing.

### S4-3 — Document automation creation and operation

- **Status:** Complete — 2026-12-30. `radar-daily` is enabled for weekdays at 06:00 `Africa/Lagos` with a 20-minute timeout and the selected workspace. A manual trigger created three completed jobs, a repeat trigger kept the count at three, and the same automation woke a stopped Sprite and exited 0. The runbook now uses the validated flags.
- **Files:** deployment/maintenance runbook.
- **Change:** Record the exact validated Sprite automation commands, a weekday schedule in the workspace timezone, the bounded timeout, and the selected workspace ID. Verify flags with `fly sprites automations create --help` before using them.
- **Done when:** One real platform automation can be created, observed waking the Sprite, and linked to a durable run. No Fly control token is needed inside the Sprite.

## Stage 5 — Box onboarding and a safe demo

### S5-1 — Improve Box onboarding honesty

- **Status:** Complete — 2026-12-30. The Box onboarding now states broad connector reach, dedicated-account advice, narrow Sprite/label grant scope, the separate app-level folder allowlist, reauthorization, and the limited upload path.
- **Files:** existing Box/setup UI.
- **Change:** Explain broad connector reach, dedicated-account advice, narrow grant scope, app-level folder allowlist, reauthorization, and what is not uploaded.
- **Done when:** The onboarding does not imply the connector grant is folder-limited.

### S5-2 — Add a labelled demo seed and reset procedure

- **Status:** Complete — 2026-12-30. `npm run seed-demo` creates a labelled sample workspace with public URLs, no contact addresses, no Box IDs, and no synthetic evidence; tests prove idempotence. The runbook documents baseline backup/restore and separate Box cleanup.
- **Files:** new seed script, operator runbook.
- **Change:** Add a clearly labelled sample profile and tracks, with only public/illustrative sources. Use real Box files for the demo; never seed synthetic Box IDs or pretend uploads.
- **Done when:** A fresh demo can be created and reset without personal data. The runbook distinguishes restoring the database from deleting Box files through Box itself.

## Stage 6 — Local verification before deployment

### S6-1 — Run the repository checks

- **Status:** Complete — 2026-12-30. Typecheck passed; 81 unit/integration files and 388 tests passed; all 53 Playwright E2E tests passed; the production build passed with 33 routes. The final run exposed a preparation-page race where an initial auto-load could overwrite a newer opportunity selection. A latest-request guard fixed it, and the clean suite was rerun successfully.
- **Action:** Run typecheck, unit tests, end-to-end tests, and a production build. Keep existing security and workflow coverage.
- **Done when:** All pass with the new tests included.

### S6-2 — Redaction and access review

- **Status:** Complete — 2026-12-30. Unexpected-error logs now contain only a bounded error name/code. Readiness and receipt APIs were checked for sessions, workspace scoping, no-store behavior, and absence of connector URLs or raw provider errors. The review result is recorded in the runbook verification table; the access-control regression suites remain in the test set.
- **Action:** Inspect readiness and receipt responses, logs, and UI states for secrets, private links, raw provider errors, and cross-workspace access.
- **Done when:** Findings are fixed and the review result is recorded in the verification template.

## Stage 7 — Provision and migrate (only after Stage 0)

### S7-1 — Create the Sprite and runtime

- **Status:** Complete — 2026-12-30. Sprite `prospect-radar` exists in `personal`, label `app:prospect-radar`, with Node v26.10.0 and npm 11.19.1. Its URL uses `public` policy while the application keeps its own sign-in.
- **Owner:** Agent, using Fly CLI, after S0-1.
- **Action:** Create `prospect-radar` with the planned resources and labels; install Node 22 and document dependencies.
- **Done when:** The Sprite exists and can run a command showing its runtime versions.

### S7-2 — Install and build the application

- **Status:** Complete — 2026-12-30. The production build succeeds on the Sprite (33 routes). Native dependencies were installed on the Sprite, not copied from Windows. The deployed tree uses the approved working changes; the public repository commit is recorded with the submission.
- **Action:** Transfer a versioned source archive, install with the lockfile, and build.
- **Done when:** A production build succeeds on the Sprite and the installed commit is recorded.

### S7-3 — Back up and migrate data

- **Status:** Complete — 2026-12-30. The old Fly Machine was stopped, its SQLite database was backed up with the backup API, the backup was verified and transferred to the Sprite, and the active Sprite database was replaced only after the old Machine was confirmed stopped. Original counts were preserved; the separately labelled demo workspace was added afterward.
- **Action:** Stop Fly writes, create and verify the backup, transfer the database/files to the Sprite, restore a scratch copy, verify counts, then activate the migrated database.
- **Done when:** Existing records are readable on the Sprite and the Fly deployment is stopped from writing. Never merge divergent databases.

### S7-4 — Start the service and verify durability

- **Status:** Complete — 2026-12-30. The HTTP service is registered on port 3000 with explicit non-secret runtime values. After a full service restart, counts were unchanged and the backup's integrity was `ok`; readiness shows storage ready.
- **Action:** Register the HTTP service on port 3000, set non-secret environment values, start it, and run health checks. Restart the service and wake the Sprite if applicable.
- **Done when:** The logged-in workspace and durable records survive restart and the readiness storage state is ready.

### S7-5 — Verify live connectors

- **Status:** Complete — 2026-12-30. Box read, folder creation, approved upload, and retrieval were verified; the 905-byte retrieved document hash matched the approved revision. Tavily passed a live probe, and a career scan produced a saved `succeeded` contribution with five results and one reconciled request. Gemini and GitHub were not connected and remain optional.
- **Action:** Check Box and Tavily inside the Sprite. Perform a Box read/upload/retrieve round trip and a Tavily discovery with a saved contribution. Verify Gemini/GitHub only if explicitly connected.
- **Done when:** A dated redacted verification record shows real results. Fixtures and mocks are labelled separately.

### S7-6 — Verify the scheduled automation

- **Status:** Complete — 2026-12-30. `radar-daily` ran through the platform automation, produced three durable jobs and a linked completed run, and a repeated trigger created no duplicates. The automation woke a stopped Sprite and exited 0.
- **Action:** Complete a manual radar cycle, then create and trigger the Sprites automation. Let it wake the Sprite. Record the platform run and resulting durable run.
- **Done when:** The automation proof and product run agree, and repeated runs do not duplicate the same local-day scan.

### S7-7 — Test sleep/restart and fallback safety

- **Status:** Complete — 2026-12-30. The service restart, Sprite stop, automation wake, and return to the login page were exercised with unchanged durable counts. A direct HTTP request did not wake a stopped Sprite (503), so auto-idle is disabled for the judging window and the service is kept reachable. The old Fly Machine is confirmed stopped and retained only as rollback.
- **Action:** Stop and wake the Sprite, restart the service, and confirm the data and readiness view. Confirm the Fly Machine is stopped from writing.
- **Done when:** Recovery is recorded and only one deployment can write.

## Stage 8 — Submission and final decision

### S8-1 — Assemble submission evidence

- **Status:** Complete — 2026-12-30. The public repository and description, live app, 63-second real-app recording, redacted verification record, and `@flydotio` social copy are assembled. The demo shows connected Box and Tavily, keeps Gemini and GitHub in their truthful `setup` states, and labels manually authored output. The entrant still submits the Hack-mas form and posts the social copy.
- **Action:** Prepare the public code link, short description, demo recording, and required social post tagging `@flydotio` where the event rules require it. Recheck the official Hackmas page for current rules and any Box rubric.
- **Done when:** Every required artifact exists and the demo does not show fabricated connector states.

### S8-2 — Final verification and go/no-go

- **Status:** Complete — 2026-12-30. Final typecheck, 81 unit/integration files, 53 Playwright tests, and the 33-route production build passed. The Sprite, Box/Tavily connectors, scheduler, restart durability, backup, and final receipt were reverified. Go decision recorded in the runbook; auto-idle is disabled for the judging window and the old Fly Machine remains stopped as rollback only. The entrant still submits the Hack-mas form and posts the social copy.
- **Action:** Re-run checks and live verification; take a final checkpoint and backup; record the commit, Sprite, service URL, and known limitations.
- **Done when:** The team can truthfully say the app is a Sprite-hosted, connector-backed, scheduler-verified submission. Do not claim the Fly Machine is eligible for the required Sprite evidence.

## Review checklist

- [ ] Requirements and plan are still the authority.
- [ ] No production change is made before review approval.
- [ ] The Sprite remains the intended final host; the Fly Machine is a temporary fallback only.
- [ ] The product still requires human approval for external actions.
- [ ] No secret or private Box material is planned for logs, seeds, research receipts, or submission files.

## Review request

Review the design and task order together.

- Reply **approve design and tasks** to authorize implementation in this order.
- Or name the task/section to change.
- Review ID: `spec-tasks-review`.
