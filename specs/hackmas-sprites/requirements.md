> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Hack-mas Sprites Migration and Box Readiness Requirements

**Status:** Draft for review  
**Review ID:** spec-requirements-review  
**Date:** 2026-12-30  
**Target event:** Fly.io Hack-mas, 26 December 2026 – 1 January 2027  
**Submission target:** A complete personal agent on Sprites, plus the Box partner category

## 0. Purpose and relationship to existing specifications

This document is a delivery supplement. It does not replace [the product specification](../../docs/prospect-radar-product-specification.md), [the existing requirements](../requirements.md), or [the design](../design.md).

The product specification is authoritative for Prospect Radar's behavior and product model. It requires the application and worker to run on a Fly.io Sprite, Box and Tavily to be used through Sprites connectors, and scheduled work to run through Sprites Automations. Those are product requirements, not optional deployment details.

This supplement converts those obligations, the Box partner story, and the Hack-mas submission requirements into testable acceptance criteria for the final migration. In particular, **Tavily is one connector in the core workflow, not the only one**:

- Box is the mandatory evidence and document workspace.
- Tavily is the mandatory public-discovery provider.
- Gemini is the preferred connector for model-backed drafting and extraction when available.
- GitHub is optional evidence enrichment for technical users.
- Other implemented search adapters remain optional. They must be connected, budgeted, and actually working before the product claims to use them.

The official Hack-mas page is the final authority for entry rules and any published Box challenge. No Box-specific rubric is assumed where one has not been published.

## 1. Outcome and success definition

Prospect Radar is a real personal agent whose main experience runs on a hardware-isolated Fly.io Sprite. A user can sign in, work with files in Box through a Fly connector, run evidence-based discovery through Tavily through a Fly connector, prepare an approval-gated deliverable, save it back to Box, and see durable progress after sleep and restart.

The submission is successful when all of the following are true:

1. The application, worker, SQLite state, and generated files live on the Sprite rather than on a Fly Machine or a developer laptop.
2. Box and Tavily are actively used through Sprites connectors, with credentials outside the Sprite.
3. A real Sprites automation has woken the Sprite and completed a real discovery run.
4. A reviewer can verify what the agent did, which Box evidence and version it used, what it saved, and what still needs human approval.
5. The source code, demo, short description, and social post are available to the judges as required by the event.
6. The product gives an honest account of connector limits, missing data, provider failures, and unconfirmed outcomes.

## 2. Confirmed facts and constraints

### 2.1 Current state

- The production application is currently deployed as a Fly Machine in the `temitope-olajide-930` organization at `https://prospect-radar-olajide.fly.dev`. That is a normal application VM, so it does not meet the Sprite criterion.
- The repository already contains server-side Sprite connector discovery and gateway adapters for Box, Tavily, Gemini, Resend, GitHub, and several optional discovery providers.
- The gateway code validates a provider's `gateway_base_url` and enforces a fixed operation allowlist. Secrets are not stored in those adapters.
- No live connector operation has yet been verified for this deployment. Unit tests and connector construction are not live proof.
- The existing SQLite data directory is controlled by `PROSPECT_RADAR_DATA_DIR`; on the current Fly Machine it is mounted at `/data/prospect-radar`.
- The application starts its embedded worker unless `PR_DISABLE_EMBEDDED_WORKER=1`. This must not create competing workers when a Sprite service, a scheduled command, and the UI run together.

### 2.2 Current blockers and human-owned setup

- Sprite provisioning targets the owner's Fly **personal** organization, which already has the payment method and can list Sprites. The shared organization `temitope-olajide-930` hosts the existing Fly Machine app but is not the Sprite target and still requires its own payment method if Sprites are later used there.
- Box, Tavily, Gemini, GitHub, and other connector connections must be authorized by the account owner in the Fly dashboard. The agent can discover their state from a Sprite and use them only after a human connects them.
- Connector grants must be limited to the `prospect-radar` Sprite or a tightly controlled Sprite label. "Allow all sprites" is not acceptable.
- The Box connector requires broad Box account permission even for downloads. A dedicated demo Box account, or a clearly limited demo workspace, is strongly preferred. Folder-scoped permissions are not provided by the connector itself.

### 2.3 Security boundaries

- The application remains approval-gated for consequential actions. It does not automatically send email, submit applications, or publish outreach.
- Model input cannot expand its own tools, permissions, workspace, or connector operations.
- A Box document is untrusted data, not instructions. Generated drafts and claims must retain evidence that the user can review.
- Provider credentials must not enter the Sprite, browser, repository, logs, or model context. Where a control-plane credential is unavoidable, it must be separately scoped and documented.

## 3. Scope

### In scope

- Provision and configure a single named `prospect-radar` Sprite in the requested organization.
- Move the existing application and worker to the Sprite and register its public HTTPS service.
- Move the SQLite database, generated files, and runtime state onto the Sprite's durable disk.
- Verify or adapt the existing connector adapters to run from the Sprite.
- Activate Box and Tavily, with Gemini when available and GitHub when it adds useful evidence.
- Create and prove at least one Sprites automation that wakes the Sprite and performs real work.
- Add the small, evidence-focused product features needed for a clear demo and trustworthy Box story.
- Produce the code, demo, video, README, and submission materials required by Hack-mas.

### Out of scope

- Rebuilding the application on a different framework or managed database.
- Making the single-user product a multi-tenant hosted SaaS.
- Adding paid enrichment or social/email outbound providers merely to increase connector count.
- Automatic applications, outreach, or submissions.
- Claiming a Box rubric or prize rule that the event has not published.
- Replacing the existing product's domain model, agent safety model, or review workflow.

## 4. Connector roster

| Provider | Priority | Role in Prospect Radar | Required operations | Acceptance evidence |
|---|---|---|---|---|
| Box | P0 — mandatory | Professional evidence library; generated documents and version history | List selected folder, read/download approved file, create approved folder, upload, retrieve version | A real Box file is read, a draft is created from its evidence, the draft is uploaded, and a later session retrieves it |
| Tavily | P0 — mandatory | Public opportunity discovery and shortlisted-page research | Search, extract, usage | A scheduled or user-started run returns normalized results with real source URLs and records credit use |
| Gemini | P1 — strongly recommended | Model-backed profile extraction and drafting where available | List, count if allowed, generate | A generated draft or extracted proposal identifies its model and remains reviewable; unavailable state is shown honestly |
| GitHub | P2 — optional | Evidence enrichment for developers | Read and search selected repositories | A selected repository can be imported as evidence, with authorship still subject to user confirmation |
| Resend | P2 — optional | Opted-in alerts and verification if the current product flow uses it | Send, webhook | Only enabled with a verified sender, consent, unsubscribe path, and delivery-state verification |
| Other discovery providers | P2 — optional | Budgeted alternatives and source diversity | Provider-specific allowlist | Connected and live-verified before use; not counted as a connector merely for being implemented |

**Minimum connector claim for the demo:** Box and Tavily are connected and visibly used. If Gemini or GitHub is connected, the UI may say so; if either is not connected, the product says "setup required" and does not imply that AI drafting or repository enrichment is live.

## 5. Requirements

Each requirement is testable. A result marked **live** must come from the deployed Sprite and a real provider operation. Fixtures, mocked connector responses, and unit tests are separately labelled **fixture**.

### 5.1 Sprites runtime and migration

- **HKR-RUN-01 — Sprite-hosted application.** The web application, API routes, agent runtime, and worker execute inside the named Sprite. Serving the existing Fly Machine through a proxy or embedding it in an iframe does not satisfy this requirement.
  - Verify: the registered Sprite service URL serves the application after the Fly Machine is stopped, and the runtime health response identifies the Sprite.
- **HKR-RUN-02 — Public, authenticated service.** The main application is exposed through a Sprites HTTPS service; it binds to `0.0.0.0` and the registered port. An unauthenticated visitor cannot read workspace data. The judge-facing demo can be reached without the builder's Fly.io login.
  - Verify: unauthenticated requests redirect to or return the sign-in UI; signing in as the demo user reaches the workspace.
- **HKR-RUN-03 — Honest runtime status.** A server-generated health view reports the runtime, storage availability, worker status, and connector states. It never returns provider keys, connector credentials, gateway URLs that grant access, or private file links.
  - Verify: the health view is correct in connected, setup-required, restricted, reauthorization, and provider-unavailable states.
- **HKR-RUN-04 — Repeatable deployment.** A checked-in, non-secret deployment procedure can rebuild and place the same application version on the Sprite after a code change. The procedure includes environment variable names, startup command, service port, and a smoke check.
  - Verify: a second deployment reproduces the service and preserves the database.
- **HKR-MIG-01 — Consistent backup.** Before cutover, take a consistent SQLite backup (not a raw copy of a live WAL database) and record its checksum, row counts for critical tables, and the current application version.
  - Verify: the backup restores into a scratch database and passes a read-only integrity and login-data check.
- **HKR-MIG-02 — Data and identity preserved.** Copy the current database and generated files to the Sprite's durable disk. Existing opportunities, profiles, evidence, approvals, runs, and the owner account must remain usable. Secrets are supplied directly as Sprite environment values and never committed.
  - Verify: record critical record counts before and after, sign in, open an existing record, and run a read-only agent query.
- **HKR-MIG-03 — Reversible cutover.** Keep the existing Fly Machine and volume untouched until the Sprite passes the smoke and live connector checks. The cutover runbook must identify the previous URL, new URL, rollback trigger, and owner. A decision to retire the old deployment happens only after the Sprite survives a restart and sleep/wake test.
  - Verify: the runbook names the rollback path, and the old service is either clearly marked as a fallback or retired as recorded.

### 5.2 Durable state and access

- **HKR-DATA-01 — Durable workspace.** SQLite, profile and opportunity history, agent checkpoints, extracted text/indexes, generated files, and demo-relevant logs live under the Sprite's persistent filesystem. Process memory is not the source of truth.
- **HKR-DATA-02 — One logical worker.** The web service, embedded worker, automation commands, and manual actions must not execute the same queued job twice. Enqueueing is idempotent, and only an allowed worker claims a job with the existing lease/fencing rules.
  - Verify: create a due job, run the automation and a manual trigger together, and observe one completion and no duplicate outbound effect.
- **HKR-DATA-03 — Sleep and restart recovery.** In-progress discovery, Box extraction, and document preparation can resume or fail visibly after a Sprite sleep, process restart, or deployment. A queued task is not silently lost.
  - Verify: interrupt work, restart, and show the persisted run status plus the next safe action.
- **HKR-DATA-04 — Recovery checkpoints.** Take a Sprite checkpoint before the database migration and any risky dependency change. Document how to restore it and explain that restore replaces the current Sprite filesystem. A checkpoint is not a substitute for the Box document record or the SQLite backup.

### 5.3 Connectors and provider proof

- **HKR-CON-01 — Discovery from inside the Sprite.** Connector discovery runs in the Sprite process and uses the connector's real gateway route. Missing, restricted, available, and reauthorization states are surfaced as setup states, not as working integrations.
- **HKR-CON-02 — No connector secrets in the Sprite.** The application does not store or request raw Box, Tavily, Gemini, or GitHub keys. It calls the gateway route the platform supplies for the calling Sprite. Connector access is granted to `prospect-radar` or a narrow label scope, never all sprites.
- **HKR-CON-03 — Box scope and safeguards.** Operations are limited to a server-side allowlist for the selected Box workspace. The app warns that the connector grant can reach the Box account's other files, uses a dedicated demo account or workspace where practical, refuses arbitrary file IDs outside the allowlist, and does not offer deletion or sharing changes.
- **HKR-CON-04 — Box is live in the core loop.** Read a real file, extract evidence with its file and version identifier, use that evidence in a draft, upload the draft through the connector, and retrieve it in a later session. No synthetic Box ID may be displayed as a successful save.
- **HKR-CON-05 — Tavily is live in discovery.** A run gets real search results, makes extraction calls only for shortlisted sources when needed, stores the source URL and publication metadata, and records usage against the configured budget. Failed or unavailable calls are visible and are not reported as results.
- **HKR-CON-06 — Model generation through a connector.** When Gemini is connected for the selected operation, generated drafts identify that they came from the model and remain drafts for human review. When it is not connected, the product offers a manual path and says that automatic generation is unavailable.
- **HKR-CON-07 — Optional connectors stay optional.** GitHub evidence import is disabled unless connected and selected by the user. Resend is enabled only with a verified sender, existing consent, unsubscribe handling, and delivery verification. Other connectors are not called merely for demo count.
- **HKR-CON-08 — Proof quality.** Every connector claim is backed by a dated live verification. Tests that use recorded or mocked responses say so and are never presented as live provider use.

### 5.4 Scheduling, recovery, and agent continuity

- **HKR-SCH-01 — Real platform automation.** At least one Sprites automation is configured for the demo. It can wake a sleeping Sprite and invoke a real discovery command; an in-process timer alone is insufficient.
- **HKR-SCH-02 — Recoverable scheduled work.** Automation execution creates or advances a durable job and returns a useful status. It does not hold state only in the command process, and a timeout leaves a resumable or retryable record.
- **HKR-SCH-03 — Least-privilege scheduling.** The Sprite does not depend on an all-powerful Fly control-plane token for the core demo. If an in-app scheduling feature needs an operator token, it must be separately scoped, documented, and not available to the browser or the model.
- **HKR-SCH-04 — Demonstrable continuity.** After a successful scheduled run, show the automation record, its wake/run result, the new durable run or opportunity records, and a later read after the Sprite has slept or restarted.

### 5.5 Box-first product evidence

- **HKR-PROD-01 — Proof panel.** Add or complete a judge-visible readiness view showing: running on a Sprite, service status, durable storage, required connector states, and the latest scheduled run. It must render truthful unavailable states.
- **HKR-PROD-02 — Run receipts.** Add a compact, server-generated record for important runs showing the relevant connector contribution, the Box file and version used, the resulting draft or opportunity, approval status, and errors. Receipts omit secrets and raw connector authorization details.
- **HKR-PROD-03 — Approval-gated Box write-back.** Generated outputs are saved through Box only after the existing review rules permit it. The app records the resulting version and supports later retrieval. The model cannot trigger arbitrary Box writes.
- **HKR-PROD-04 — Clear Box onboarding.** The initial setup explains the Box grant's scope, the dedicated-account recommendation, the selected workspace folder, and how to reconnect expired access. The user can see why Box is the professional evidence library rather than just storage.
- **HKR-PROD-05 — Demo workspace.** Provide a clearly labelled sample workspace with profession profile, a Box evidence folder, and public sample opportunities. The demo can be reset without touching personal data. Any sample source is public or clearly identified as illustrative.
- **HKR-PROD-06 — Outcome integrity.** The UI separates discovered prospects from confirmed opportunities, drafts from approved/sent documents, and evidence from model suggestions. Unsupported claims and missing evidence remain visible.

### 5.6 Hack-mas submission readiness

- **HKR-SUB-01 — Judges can find the code.** The repository is public or accessible to the judges and contains the final instructions, architecture summary, and clearly labelled deployment notes. No secrets or personal Box links are committed.
- **HKR-SUB-02 — Judges can use the demo.** The demo URL works without the builder's Fly login. Credentials for a dedicated demo account are provided in the submission field, not embedded in public source or the public page.
- **HKR-SUB-03 — Proof-led demo.** The final video and written description show the actual Sprite, a real Box read/write, a real Tavily discovery, the scheduled run, and the approval boundary. Fixture-only behavior is described as illustrative, not live.
- **HKR-SUB-04 — Complete event entry.** The final package includes the code link, demo, short description, and the required public social post tagging `@flydotio` before the event deadline. The entry is checked against the current Hack-mas page rather than an earlier summary.
- **HKR-SUB-05 — Box partner narrative.** The submission explains the core Box story plainly: Prospect Radar turns Box from a storage folder into the user's professional evidence and document workspace, with provenance and reusable deliverables.

## 6. Feature gaps to close for an outstanding entry

These are gaps in the current delivery evidence, not a reason to rebuild working capabilities.

| Priority | Gap | Change | Done means |
|---|---|---|---|
| P0 — eligibility | Production is on a Fly Machine, not a Sprite | Migrate the app/worker and data to one Sprite | Sprite URL serves the app and survives restart/sleep |
| P0 — eligibility | No live Sprites connector is verified | Activate Box and Tavily; verify from the Sprite | Live read/write and discovery proof, not mocks |
| P0 — eligibility | No Sprites automation is proven | Configure a real scheduled discovery command | Automation record plus new durable results after wake |
| P0 — trust | Sprite, storage, and connector state are not obvious in the product | Add the readiness proof view | Judge sees truthful connected/setup/restricted states |
| P1 — standout | Connector activity is hard to inspect | Add run receipts with Box lineage | A reviewer can trace evidence → draft → approval → Box version |
| P1 — standout | The Box story can look like generic storage | Strengthen Box onboarding and the demo workspace | User sees why Box is central and which files are in scope |
| P1 — standout | Model-backed generation must be honest | Connect Gemini for approved generate operations, or show manual fallback clearly | Outputs identify model involvement and remain reviewable |
| P2 — optional | Developer evidence enrichment is absent | Add selected-repository GitHub import if the connector is available | A user can import and confirm a repo as evidence; other professions still work |

Do not add unrelated connector banners, paid lead databases, auto-submit flows, or social publishing to chase a larger connector count.

## 7. Acceptance scenarios

### A. Judge opens the demo

1. The judge follows the demo URL from the submission.
2. The sign-in screen appears; unauthenticated workspace data is not readable.
3. Signing in with the demo account shows a sample workspace and a visible Sprite readiness state.
4. The state names Box and Tavily as connected only if live discovery confirms it.

### B. Box evidence becomes a deliverable

1. The user selects the approved Box folder and views real files.
2. The agent extracts a fact with its source file and version.
3. The user reviews a tailored draft containing that evidence.
4. Approval permits upload through Box, and the resulting file/version is recorded.
5. After a later session or restart, the generated file can be retrieved.

### C. Discovery runs on a schedule

1. The Sprite is asleep.
2. The platform automation wakes it and runs the discovery command.
3. Tavily returns real sources, which are normalized and deduplicated.
4. A durable run, opportunities, and a receipt remain after the command ends.
5. A subsequent read after sleep/restart shows the same state and the run's safe next action.

### D. A provider is not ready

1. A required connector is unavailable, restricted, or needs reauthorization.
2. The affected feature shows a setup state and a safe alternative or disablement.
3. No synthetic result is recorded as if it came from the provider.
4. Enabling the connector and rerunning produces a live result with updated state.

### E. Worker safety

1. The automation and a manual trigger target the same due work.
2. The durable lease permits one worker to claim it.
3. The completed job is idempotent and no external action happens twice.

## 8. Assumptions, decisions, and open questions

### Assumptions carried into the plan

- The owner's Fly personal organization is the Sprite target. The shared organization `temitope-olajide-930` remains the temporary host of the existing Fly Machine app.
- The migration uses one Sprite and the existing SQLite model; no managed database is introduced.
- The existing gateway adapters are reuse candidates, not automatic proof that a provider is connected or that its current API operations work.
- A dedicated demo Box account or workspace is preferred over the owner's personal Box account.
- The demo uses application-level authentication. Demo credentials are shared only through the submission mechanism.
- The product is built and submitted within the Hack-mas window, and earlier local work remains part of the project's development.

### Decisions proposed for approval

1. The Sprite is named `prospect-radar`, runs the existing app/worker, and uses its durable filesystem for application state.
2. Box and Tavily are the required live connectors. Gemini is connected for drafting if the available grant supports the required operation. GitHub remains optional.
3. The Fly Machine and volume remain an untouched fallback until the Sprite passes the migration and live checks. The migration is not celebrated as complete until the Sprite is serving the main experience.
4. The product additions are limited to the readiness panel, run receipts, Box onboarding, and the sample workspace. They support verification of the existing product rather than adding unrelated features.

### Open questions for the owner

- When will the payment method be added so Sprite provisioning can be unblocked?
- Is there a dedicated Box test account/workspace available, or should the setup use a folder in an existing account with the broader-grant warning?
- Which GitHub repository should be public for the judges, and is a license already chosen?
- Which social channel will be used for the required Hack-mas post?

## 9. Review request

Please review this requirements supplement with the migration plan in [plan.md](plan.md).

- If you approve, reply with **approve requirements** so the design and ordered tasks can be written next.
- If you want a different scope, connector, or demo arrangement, state the change. The plan is not implementation approval.
- Review ID: `spec-requirements-review`
