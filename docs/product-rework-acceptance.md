# Prospect Radar product rework: acceptance ledger

Recorded: 2027-01-01 (local acceptance environment)

This ledger separates what was demonstrated from what remains blocked by
external provider configuration. A slice is marked **verified** only when its
database and backend behavior was exercised and, where applicable, the customer
flow was exercised in the browser. The Field Desk visual identity was preserved.

## Overall status

| Area | Status | Evidence |
| --- | --- | --- |
| Profile and opportunity preferences | Verified locally | Browser screenshots, integration tests, manual-fact browser run |
| Box connection, approved folders, import | Implemented, backend tested; **live OAuth not verified** | Box OAuth/isolation/restriction tests in the full suite; live activation blocked |
| Evidence processing and AI-assisted extraction | Verified with configured test transport; **live Gemini not verified** | Extraction route, evidence-linked fact test, browser manual-fact run, Gemini consent/budget tests |
| Discovery and Radar | Backend and scoring verified; **live Tavily run not verified** | Discovery/scoring tests, Radar screenshots |
| Pipeline | Verified locally | Pipeline integration tests, Pipeline screenshot |
| Preparation | Verified locally | Document integration tests, Preparation screenshot |
| Approvals | Verified locally | Document decision tests and browser request-changes run |
| Jobs, scheduling, notifications | Verified locally; **live email delivery not verified** | Jobs/notifications integration tests, Jobs and Notifications screenshots |
| Overview, settings, customer cleanup | Verified locally | Overview/settings screenshots, Records redirect browser check |
| Production deployment | **Deployed and healthy** | Fly image `deployment-01MB7FWJ9P0PB2VGKAP05NRCWA`; `/api/health` HTTP 200; `/login` HTTP 200 |

## Verification run

All commands were run against the project's real PostgreSQL test database, using
the migration runner and forced row-level security.

- `npm run typecheck` — passed.
- `npm run build` — passed.
- `npm test` with `TEST_DATABASE_URL` — **55 test files, 283 tests passed**.
- Browser acceptance run — manual fact saved, manual fact visible on Profile,
  revision-specific request-changes saved, and `/workspace/records` redirected
  out of the customer workspace.
- Screenshots and logs are under `docs/acceptance-screens/`, `full-test-final.log`,
  `build-final.log`, and `acceptance-interactions.log`.
- Production: migration `0018` was applied to the Neo Postgres database and the
  new pipeline tables were granted to the production application role
  (`pr_app`). The verified commit was deployed to Fly as image
  `deployment-01MB7FWJ9P0PB2VGKAP05NRCWA`. The machine was started and
  `https://prospect-radar-prod.fly.dev/api/health` returned HTTP 200 with
  database, worker and queue checks passing; the live login page returned 200.

## Slice ledger

### S0 — Product/workflow audit

- Audited workspace routes, PostgreSQL migrations, APIs, Box, Gemini, discovery,
  document, worker, notification and RLS paths.
- Result: **verified as an audit input**; this is not a user-facing feature.
- Implementation map was applied through the slices below rather than left as a
  proposal.

### S1 — Professional profile and opportunity preferences

- **S1.1** Customer profile uses understandable fields (name, what they do,
  location, time zone, summary), not a raw JSON editor. — **Verified.**
- **S1.2** Opportunity preferences are edited through typed track forms with
  activation and validation, not raw JSON. — **Verified** by existing track APIs
  and screenshots.
- **S1.3** Confirmed profile facts are visible on the Profile page. — **Verified
  in browser** after adding a fact.
- **S1.4** Customers can add professional facts manually without Box or AI. —
  **Verified in browser.** New types include experience, skill, service,
  education, achievement, certification and availability.
- **S1.5** Confirmed facts use one profile-fact source for matching and
  preparation. — **Verified** by document generation including confirmed facts
  and by the pipeline/discovery integration tests.

### S2 — Personal Box connection

- **S2.1** Workspace-scoped Box OAuth, approved-folder enforcement, read-only
  browsing/import, duplicate-safe imports and 10 MB/supported-type checks are
  implemented in the existing Box module. — **Backend tests pass**; the live
  provider flow was not run.
- **S2.2** Box is optional and manual entry remains available when Box is
  unavailable. — **Verified** by the manual-fact browser run and honest Box
  unavailable state.
- **S2.3** Customer-facing Box copy no longer exposes service-boundary internals.
  — **Verified** in screenshot/code review.
- **S2.4** Live connection and live folder/file import. — **Blocked** by
  provider configuration; see external status below.

### S3 — Evidence and AI-assisted review

- **S3.1** Imported evidence supports extraction and proposed facts linked back
  to the source evidence item. — **Verified** by
  `tests/integration/gemini-evidence-link.test.ts`.
- **S3.2** Owner-only “Suggest facts with AI” action reads workspace evidence,
  requires consent and uses the existing budget path. — **Implemented and
  route-tested**; no live provider call was made.
- **S3.3** Customers can confirm, correct and reject proposed facts; rejected
  facts are excluded from downstream selection. — **Verified** by API/UI code
  and integration coverage.
- **S3.4** Confirmed facts reach the Profile and preparation inputs. — **Verified**
  in browser and document tests.

### S4 — Discovery and Radar

- **S4.1** Discovery scoring is an explicit, deterministic keyword screen rather
  than invented prediction. — **Verified** by unit tests.
- **S4.2** Active track preferences feed discovery and results are stored as
  opportunities with source metadata. — **Verified** by discovery integration
  tests.
- **S4.3** Radar supports real result review, filtering, source links, save and
  dismiss actions. — **Verified** by API/UI implementation and screenshot.
- **S4.4** Distinct states are represented (not run, running, completed with no
  results, failed, discovered). — **Implemented** in the customer UI and job
  status mapping.
- **S4.5** A live discovery request against Tavily. — **Blocked** by provider
  configuration.

### S5 — Pipeline

- **S5.1** Saving an opportunity creates or reuses a pipeline record without
  duplicating the opportunity. — **Verified** by pipeline integration tests.
- **S5.2** Track-specific stages are applied and status changes recorded in
  append-only history. — **Verified** by pipeline tests and screenshot.
- **S5.3** Notes, contacts and next actions persist with the pursuit. —
  **Verified** by the pipeline API/UI and integration coverage.
- **S5.4** Saved opportunities link back to source and preparation activity. —
  **Verified** by pipeline relationship tests.

### S6 — Preparation

- **S6.1** A draft can be created for a selected opportunity from confirmed
  facts, with the document related to that opportunity. — **Verified** by
  document integration tests.
- **S6.2** Saved edits create a new revision and past revisions remain visible.
  — **Verified** by document tests.
- **S6.3** Supporting facts and evidence remain linked to the document. —
  **Verified** by generated-document facts and evidence links.
- **S6.4** AI-generated drafting. — **Not implemented in this slice.** The
  current preparation path creates evidence-grounded manual drafts; Gemini is
  used for evidence extraction, not live document drafting.

### S7 — Approvals

- **S7.1** The approval queue lists pending revisions with their document,
  opportunity, revision and status. — **Verified** by approvals screenshot.
- **S7.2** Approval is recorded against the exact revision and a stale revision
  is rejected. — **Verified** by document tests.
- **S7.3** Saving a new revision does not inherit an earlier approval. —
  **Verified** by document tests.
- **S7.4** Approve, reject and request-changes decisions receive real
  revision-specific review notes. — **Verified** by document tests; request
  changes was also exercised in the browser.
- **S7.5** Approval does not silently send or publish anything. — **Verified** by
  review-only API behavior.

### S8 — Jobs, scheduling and notifications

- **S8.1** Discovery can be run from the customer page and produces a real
  tenant-scoped job. — **Verified** by jobs tests and screenshot.
- **S8.2** Scheduling uses understandable choices (hourly through weekly) with a
  real saved schedule and explicit consent. — **Verified** by jobs tests and UI.
- **S8.3** Customers can pause, resume and see job history. — **Implemented**
  and covered by jobs tests/UI.
- **S8.4** Notification preferences no longer present a mock delivery as sent,
  and the UI states when email delivery is unavailable. — **Verified** in code
  and screenshots.
- **S8.5** Live email delivery through the centrally operated service. —
  **Blocked** by provider configuration.

### S9 — Overview, settings and cleanup

- **S9.1** Overview metrics are derived from PostgreSQL state and new users get
  an actionable next-steps view. — **Verified** by code and screenshot.
- **S9.2** Records is no longer in customer navigation and redirects to the
  workspace. — **Verified in browser**.
- **S9.3** Customer settings do not present centrally managed provider
  inventories (Tavily, Gemini, Resend, Neon, Fly.io). — **Verified** in settings
  implementation.
- **S9.4** Box remains the only customer-managed integration presented in
  settings/product navigation. — **Verified**.

## Database and backend changes

- Added migration `0018_pipeline_records.sql`: pipeline records and append-only
  stage events, with workspace relationships and indexes.
- Added pipeline repositories and APIs under `src/modules/pipeline/` and the
  opportunities/pipeline route handlers.
- Added browser-safe discovery scoring in `src/modules/discovery/scoring.ts` and
  persisted discovery outcomes through the existing discovery module.
- Added `POST /api/evidence/[id]/extract` and evidence-item links on suggested
  facts.
- Extended profile fact creation to accept achievement and certification facts.
- Added revision-specific review decisions (approve, reject, request changes)
  and persisted document/revision statuses.
- Kept forced RLS on tenant tables and added runtime grants for the new pipeline
  tables in `specs/postgres-saas/neon-runtime-role-grants.sql`.
- Preserved PostgreSQL as the only application database.

## External provider status

### Box

Personal, workspace-scoped OAuth and approved-folder enforcement are implemented
and covered by Box OAuth, connector-restriction and tenant-isolation tests. A
live Box connection was **not** exercised here. Customer Box activation requires
an operator-created Box OAuth app and the `BOX_CLIENT_ID`, `BOX_CLIENT_SECRET`,
`BOX_OAUTH_REDIRECT_URI`, `BOX_OAUTH_SCOPES`, `BOX_TOKEN_ENCRYPTION_KEYS`,
`BOX_TOKEN_ENCRYPTION_ACTIVE_KEY_ID` and `BOX_STAGING_ENABLED` settings, with
live-provider approval. The local production key list did not contain those
settings.

### Gemini

The provider transport, consent policy, per-workspace budgets, reservations and
evidence-backed fact mapping are implemented and tested. Live calls were not
made in this environment. The existing deployment runbook records that the
configured model was retired by the provider and returns HTTP 404, so live
activation remains blocked until an approved supported model is selected and
the live flag/per-workspace budget settings are enabled. The local production
key list did not contain `GEMINI_API_KEY` or the live-enable flags.

### Tavily discovery and Resend notifications

The real provider paths and budgets exist in the backend. The local production
key list did not contain `TAVILY_API_KEY` or `RESEND_API_KEY`, and provider
activation is controlled by operator approval and platform flags. Live
discovery and live email delivery were therefore not represented as verified.

## Acceptance journeys

- **Journey A (manual setup without Box):** manual fact creation, Profile
  visibility, pipeline persistence and preparation inputs are verified. The
  live Tavily discovery step is blocked. Status: **partially verified; live
  provider step blocked.**
- **Journey B (Box to professional profile):** implemented and covered at the
  backend/test level, but the personal Box OAuth/licence handshake was not run
  live. Status: **blocked on Box provider configuration.**
- **Journey C (Box evidence to document preparation):** the evidence → proposed
  fact → confirmed fact → document connection is implemented and tested;
  importing the supporting case study from a live Box account was not run.
  Status: **partially verified; live Box step blocked.**
- **Journey D (discovery and pursuit):** pipeline, preparation and document
  revision behavior are verified locally; live provider discovery is blocked.
  Status: **partially verified; live provider step blocked.**

## Remaining blockers and unverified criteria

1. Live Box OAuth, folder approval, browsing and import with a customer Box
   account.
2. Live Gemini extraction using an operator-approved, currently available model.
3. Live Tavily discovery and the platform request caps being activated.
4. Live notification delivery through the configured email provider.
5. AI-assisted document drafting was not part of this implementation; document
   preparation remains evidence-grounded manual drafting.

The code is deployed and the production health check passes. Do not mark the
product objective fully complete until the four live-provider journeys above
are exercised in the configured environment.

## Screenshots

- [Overview](acceptance-screens/overview.png)
- [Radar](acceptance-screens/radar.png)
- [Pipeline](acceptance-screens/pipeline.png)
- [Preparation](acceptance-screens/preparation.png)
- [Approvals](acceptance-screens/approvals.png)
- [Approval request-changes result](acceptance-screens/approvals-request-changes.png)
- [Evidence](acceptance-screens/evidence.png)
- [Evidence manual fact result](acceptance-screens/evidence-manual-fact.png)
- [Notifications](acceptance-screens/notifications.png)
- [Profile with confirmed facts](acceptance-screens/profile-with-manual-fact.png)
- [Box](acceptance-screens/box.png)
- [Jobs and discovery](acceptance-screens/jobs.png)
- [Records redirects to the workspace](acceptance-screens/records-redirect.png)
