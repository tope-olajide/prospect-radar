> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Hack-mas Sprite Migration and Box Readiness Design

**Status:** Approved — implementation in progress  
**Review ID:** spec-design-review  
**Date:** 2026-12-30  
**Requirements:** [requirements.md](requirements.md)  
**Plan:** [plan.md](plan.md)  
**Existing technical design:** [specs/design.md](../design.md)

## 1. Scope and design position

This is a delta design. The existing [technical design](../design.md) and the implementation already in `src/` remain authoritative for the product model, agent safety, Box evidence, connector adapters, job leases, and preparation workflow.

The migration changes the host and the proof surface; it does not introduce a new agent architecture. The implementation must preserve these existing properties:

- one personal workspace and one SQLite database;
- model/tool boundaries and approval-gated consequential actions;
- connector calls through `src/integrations/gateway` and the existing per-provider adapters;
- durable jobs claimed through `src/jobs/store`;
- source and Box-file-version provenance on evidence and generated documents;
- the app-level sign-in and CSRF rules.

The target is an application that runs as a Sprite service, discovers connectors from inside the Sprite, survives sleep/restart, and exposes truthful operational evidence.

## 2. Decisions

1. **Use the source application on the Sprite.** Install Node 22 (matching the existing Dockerfile), the document dependencies, and the repository on the Sprite. Build there and run `next start` on port 3000. No new registry or image pipeline is required for this migration.
2. **Use one Sprite and one web service.** The service runs the app and its embedded worker. Do not start a second long-running worker process. A scheduled command may claim jobs through the same lease-protected queue.
3. **Abstract the durable root.** The existing code assumes `/data/`. The Sprite uses a path under `/home/sprite/`. A configurable durable root plus `PROSPECT_RADAR_DATA_DIR` replaces the hardcoded `/data/` assumption.
4. **Treat automation control as operator-owned.** For the hackathon, the operator creates the Sprites automation with the Fly CLI. The Sprite does not need a long-lived Fly control-plane token to run scheduled discovery. Existing in-app schedule writing remains unavailable unless a separately scoped control token is deliberately configured.
5. **Derive receipts; do not duplicate them.** Use `runs`, `run_steps`, `provider_contributions`, `generated_documents`, `document_box_uploads`, and existing evidence tables to build receipts. Do not add a second audit database or copy raw connector payloads.
6. **Keep connector states server-derived.** The UI reads connector health from approved gateway discovery. It never infers "connected" from a provider policy row, an environment value, or a successful unit test.
7. **Keep fixtures distinguishable.** Existing `provider_contributions.fixture` and test labels remain; demo seeds are explicitly marked sample data. No seeded Box ID or sample upload can appear as a live result.

## 3. Runtime and deployment

### 3.1 Sprite layout

Use a single Sprite named `prospect-radar` in the owner's Fly **personal** organization. The existing Fly Machine app remains temporarily in the shared `temitope-olajide-930` organization; that organization is not the Sprite target.

Proposed filesystem layout:

```text
/home/sprite/prospect-radar/
├── app/                 # versioned application source and built artifacts
├── data/                # persistent SQLite, generated files, encryption material
├── backups/             # operator-created SQLite backups
└── runbooks/            # non-secret deployment and migration notes
```

`PROSPECT_RADAR_DATA_DIR` points to `/home/sprite/prospect-radar/data`. Database files, generated files, and files currently written under the data directory must remain there. Temporary files go in a separate temporary directory and are never treated as durable.

The Sprite needs Node 22 and the native document dependencies used by the current Dockerfile (`poppler-utils` and `tesseract-ocr`). Native dependencies must be installed before building the application.

### 3.2 Environment names

Set these values in the Sprite environment or service configuration, not in source:

- `NODE_ENV=production`
- `PORT=3000`
- `PROSPECT_RADAR_DATA_DIR=/home/sprite/prospect-radar/data`
- `PROSPECT_RADAR_DURABLE_ROOT=/home/sprite`
- `PROSPECT_RADAR_RUNTIME_KIND=sprite`
- `PROSPECT_RADAR_SPRITE_NAME=prospect-radar`
- `PROSPECT_RADAR_APP_URL=https://<the registered Sprite service URL>`
- `PROSPECT_RADAR_SEED_USERNAME`
- `PROSPECT_RADAR_SEED_PASSWORD`
- `NOTIFICATION_ENCRYPTION_KEY` (only if the notification flow is enabled)
- existing Resend/Gemini model path variables only when their connector and flow are verified

Do not set Box, Tavily, Gemini, GitHub, or other connector API keys. `FLY_CONTROL_TOKEN`, `FLY_ORGANIZATION`, and `FLY_SPRITE_NAME` are optional control-plane values, not connector credentials. Do not add the control token for the initial migration.

### 3.3 Service and process model

Register the main HTTP service on port 3000 and make the application URL available to the demo user. The service binds `0.0.0.0`. The Sprite's `sprite-env` binary and the app must run in the same Sprite context so gateway discovery can identify the calling Sprite.

The web process starts the existing embedded worker through `src/instrumentation.ts` unless `PR_DISABLE_EMBEDDED_WORKER=1`. Keep the default for the one-service deployment. The scheduled command is a bounded one-shot process, not a polling loop. It enqueues/claims through `src/jobs/store` and does not create a second worker process.

Before switching the demo URL, the operator must have an updated migration runbook that records the installed Node version, the application commit, the service name, the service port, and the command used to start it. The runbook must not contain environment values or credentials.

### 3.4 Update procedure

1. Copy a versioned source archive into the Sprite's application directory, excluding local databases, generated files, and secrets.
2. Install with the lockfile. Build with the production environment.
3. Stop/restart the service only after the build succeeds.
4. Run the startup migration path and a smoke request against the Sprite URL.
5. Confirm the durable data path still contains the previous version's data and record the new commit.

The implementation should provide a documented operator procedure rather than a new deployment service. The Sprite tooling remains the source of truth for service state.

### 3.5 Existing Fly Machine behavior

The current [fly.toml](../../fly.toml) and Dockerfile remain valid for the fallback deployment. Do not remove the fallback configuration during development. After the Sprite passes verification, either stop the Fly app or clearly mark it as a stop-only fallback in the deployment notes; do not leave two writable public copies.

## 4. Connector contract

### 4.1 Discovery and operation allowlist

Keep `discoverConnector(name)` as the only source of runtime gateway state. The existing per-provider allowlist in `src/integrations/gateway` remains the hard boundary; a platform "connected" result does not make an unlisted operation available.

Extend connector health only enough to request a subset of providers. The default remains all known providers for the existing settings view. The new readiness view requests:

`box`, `tavily`, `gemini`, `github`

The response exposes a normalized state, a human-readable reason, and, where useful, a setup/manage link. It does not expose provider keys, request headers, signed file links, or raw gateway responses.

Use these state meanings consistently:

| State | Meaning in the UI |
|---|---|
| connected | Discovery reports a usable route and the required operation is allowed |
| setup | The provider is available but not connected, or required setup is incomplete |
| restricted | The connector is connected but policy or allowlist denies this Sprite/operation |
| reauthorization | The stored authorization needs renewal |
| unavailable | Discovery is unsupported, the gateway is unreachable, or the runtime cannot run discovery |

### 4.2 Box-specific contract

The Box adapter already enforces typed operations and approved folder IDs. Preserve that design:

- list the approved workspace;
- read/download an approved file;
- create an approved folder;
- upload a document only after the approval/state check;
- retrieve a recorded version.

The gateway has broader Box-account reach than the app's folder allowlist. Surface that difference in onboarding. Do not add a generic Box API, deletion, sharing, or administration operation.

Record the evidence file name and Box version on any generated-document claim. Record a Box file ID and version only after a successful upload response. A failed or uncertain upload remains failed/needs reconciliation and is never shown as saved.

When the connector is unavailable, the app may still present locally generated drafts and manual upload instructions. It must not fabricate a Box save or make the draft look integrated.

### 4.3 Provider operation checks

Before a live check is labelled successful, verify that the actual returned shape is one the adapter accepts. If an operation is returned by platform discovery but the adapter lacks a verified route or response contract, mark it unimplemented and keep the feature disabled. Correct the adapter only against observed provider behavior, with the response sanitized before logging.

## 5. Durable state and single-worker rule

### 5.1 Durable root abstraction

Replace the hardcoded `/data/` assumption with an explicit durable-root setting.

- Add `PROSPECT_RADAR_DURABLE_ROOT` with the existing default `/data` for the Fly Machine.
- Update the durable-path check to accept only an absolute path under the configured root. Reject empty paths, `..`, and paths whose normalized form escapes the root.
- Make the existing Fly runtime validation use the configured root instead of its literal `startsWith("/data/")` check.
- Keep `PROSPECT_RADAR_DATA_DIR` as the application data-directory setting. On the Sprite set the root to `/home/sprite` and the data path to `/home/sprite/prospect-radar/data`.

The helper is a deployment guard, not a substitute for filesystem permissions. Its tests must cover an allowed Fly path, an allowed Sprite path, traversal attempts, malformed paths, and a path that only shares a textual prefix with the root.

### 5.2 Database and files

The application uses the existing SQLite database name and migrations. Database files and any encrypted notification material stay in the data directory. No migration copies `/data` assumptions into new code.

Before migrations or dependency changes, create an operator backup with a consistent SQLite operation and verify it. The implementation should add a small server-side backup utility or document an equivalent command that:

1. opens the configured database;
2. creates a consistent backup under the configured backup path;
3. checks integrity;
4. prints critical table counts and a checksum;
5. never prints secrets or row contents.

### 5.3 Single-worker invariant

The existing claim operation, lease token, and fencing rules remain the guard. The new single-service topology must not create an independent polling worker:

- the embedded worker is the only continuous polling process;
- an automation command may enqueue work and drain a bounded number of jobs;
- any job claimed by either path must use the existing lease/fencing checks;
- completion, retry, and failure must require the claim token.

Add a concurrency test that runs two claim attempts for the same due job and proves one lease wins. The scheduled command should identify its worker id so its job activity is visible.

## 6. Scheduled discovery

### 6.1 New command

The current scheduled job handles due work, not discovery. Add a small, testable one-shot discovery command for the Sprite automation.

Target module: `src/jobs/radar-cycle.ts`  
Package script: `npm run radar-cycle -- --workspace-id <workspace-id>`

It accepts a workspace ID and, optionally, a comma-separated track filter. It:

1. opens the configured database;
2. selects active Career, Client Acquisition, and/or Projects tracks;
3. for each track, creates a time-zone-aware daily idempotency key;
4. queues work with the existing `queueTrackScan` path so the normal provider routing, budgets, and plan validation apply;
5. drains only a bounded number of queued jobs through the shared worker;
6. prints a small JSON result with workspace, per-track queue outcome, processed job count, and errors.

The daily key must use the workspace's configured timezone, not the server's default. It should resemble `radar:<local-date>` and is passed to the existing `queueTrackScan` idempotency mechanism. The platform automation's schedule and this key provide two layers of duplicate suppression.

The command must respect setup failures: no active track, no confirmed profile data, no verified free-only provider, and a missing connector must be reported clearly rather than silently converted into an empty success. The automation may exit non-zero for setup failure, but it must not discard the diagnostic status.

### 6.2 Sprites automation

The operator creates one automation after the Sprite, code, data directory, and connectors are verified. The automation should use the platform's wake behavior and a bounded timeout. Use a weekday discovery window in the workspace's chosen timezone.

The exact CLI flags are checked with `fly sprites automations create --help` before creation. The automation command has this shape:

```text
cd /home/sprite/prospect-radar/app
npm run radar-cycle -- --workspace-id <workspace-id>
```

The automation is not stored as a secret and does not need a Fly API token inside the Sprite. Record its name, cron expression, timezone, and Sprite in the migration notes. Use the platform's own automation and execution records as the primary proof, and use the durable run results as the product proof.

Keep the existing in-app schedules for due work. Do not add a second schedule engine. The readiness view must label a platform-created discovery automation separately from locally stored due-work schedules.

### 6.3 Failure and retry behaviour

Queued scans remain durable if the automation process ends early. Claimed jobs use the existing retry and lease-expiry rules. Do not blindly retry expensive calls; follow the provider's existing failure classification and budget guard. An automation timeout is not a successful discovery run.

## 7. Readiness and run receipts

### 7.1 Readiness service

Add a server-only module, `src/modules/runtime/readiness.ts`, that returns a single normalized object:

```ts
interface RuntimeReadiness {
  runtime: {
    kind: "sprite" | "fly-machine" | "local" | "unknown";
    name: string;
    source: "environment";
  };
  storage: {
    state: "ready" | "unavailable";
    durableRootConfigured: boolean;
    writable: boolean;
    integrity: "ok" | "failed" | "unchecked";
  };
  worker: {
    embedded: boolean;
    state: "enabled" | "disabled" | "active" | "idle" | "unknown";
    lastActivityAt: string | null;
  };
  connectors: Array<{
    name: string;
    state: "connected" | "setup" | "restricted" | "reauthorization" | "unavailable";
    reason: string | null;
  }>;
  lastScheduledDiscovery: {
    id: string;
    status: string;
    finishedAt: string | null;
    jobId: string;
  } | null;
}
```

`runtime.kind` comes from explicit deployment environment values. It is never inferred from the URL or a request header. In a Sprite, the operator sets `PROSPECT_RADAR_RUNTIME_KIND=sprite`; outside it, unknown/local is reported honestly. The real runtime identity is separately checked with the platform CLI during verification.

`storage` uses the configured durable root and a lightweight writable probe inside the data directory. Run an integrity check on the readiness route only when it is not an expensive operation; otherwise cache the result and report "unchecked" rather than pretending.

`worker` reports whether the embedded worker is enabled and the most recent job claim/update timestamp for the workspace. If there is no recent activity, say idle or unknown. Do not present "process exists" as a health guarantee without a heartbeat mechanism.

`lastScheduledDiscovery` comes from the most recent jobs created with the explicit automation idempotency prefix, joined through `run_jobs` to the run records. It records the latest outcome, not an optimistic "scheduled" label.

Add `GET /api/runtime/readiness` with the existing workspace-session check, `Cache-Control: no-store`, and no unauthenticated data. The readiness serializer must not include paths, environment values, connector URLs, error payloads, or links from Box metadata.

### 7.2 Readiness presentation

Add a server-rendered **System readiness** card to the Overview and a fuller version in Settings. It should use existing design-system classes and be readable at the supported mobile width.

The card's visual state follows the data:

- a ready state only when runtime, storage, and required connectors are confirmed;
- a setup state when any required connector is unconfigured;
- a warning when connector authorization is restricted or needs renewal;
- an unavailable state when the storage or runtime cannot be verified.

Box and Tavily are labelled "required"; Gemini and GitHub are labelled "optional for this demo". Connector setup links are shown only when supplied by the platform. The latest automation result is linked to a run receipt when one exists. No judge should have to interpret a green badge that is based solely on an environment variable.

### 7.3 Run receipts

Add a server-only `src/modules/runs/receipts.ts` with `getRunReceipt(sqlite, workspaceId, runId)` and a scoped API:

`GET /api/runs/[id]/receipt`

The receipt is an aggregation, not a new event store. It uses:

- the run and its steps (`runs`, `run_steps`) for execution state and safe step summaries;
- `provider_contributions` for provider, operation, outcome, usage, and fixture flag;
- `source_observations` and evidence rows for source and Box provenance;
- generated documents linked through opportunity or run relationships;
- `document_box_uploads` for the resulting Box file name, version, and upload status;
- approvals for the human decision state.

Keep the payload deliberately narrow:

```ts
interface RunReceipt {
  run: {
    id: string;
    kind: string;
    status: string;
    startedAt: string | null;
    finishedAt: string | null;
  };
  contributions: Array<{
    provider: string;
    operation: string;
    outcome: string;
    actualUnits: number | null;
    fixture: boolean;
  }>;
  sources: Array<{
    provider: string;
    title: string | null;
    url: string | null;
    observedAt: string | null;
  }>;
  evidence: Array<{
    name: string;
    boxVersion: string;
    kind: string;
  }>;
  outputs: Array<{
    label: string;
    revision: number;
    status: string;
    boxVersion: string | null;
  }>;
  approvals: Array<{
    action: string;
    revision: number;
    approvedAt: string | null;
  }>;
}
```

The implementation must not return provider error text, raw files, signed links, tokens, internal paths, account IDs, or connector response bodies. Error codes and safe human messages are allowed. If a relation cannot be established, omit it rather than implying a stronger link.

The UI surfaces receipts from the Agent Activity run and from scan/opportunity detail. The focus is traceability: provider contribution → Box evidence version → draft/revision → human approval → Box upload. It does not turn the receipt into an export or a raw log viewer.

### 7.4 Provenance rules

- Box-backed facts retain their evidence file ID/version. Receipts show the file name and version, not a raw Box URL.
- A provider contribution remains `fixture` where it came from a fixture, even in a demo.
- A draft can have zero Box outputs. The UI must say "not saved to Box" rather than implying success.
- Upload status comes from the existing upload record: uncertain/failed uploads are never labelled saved.

## 8. Box onboarding and demo workspace

### 8.1 Box onboarding

Extend the existing Box/setup surface with a short, always-visible explanation:

1. The Fly grant can reach files beyond the selected folder.
2. Use a dedicated demo account/workspace when practical.
3. Grant only the named Sprite or its narrow label scope.
4. Prospect Radar enforces an application-level folder allowlist, but this does not change the connector's account-level grant.
5. Reconnect when the connector reports reauthorization needed.

The UI may show the platform-provided setup/manage destination but not connector credentials or raw gateway paths. Do not add a delete or sharing button; link to the provider's own management surface only where appropriate.

Reuse the existing Box folder selection and scope checks. If the user has not selected an allowed folder, all Box ingestion actions remain disabled.

### 8.2 Demo workspace

Use one clearly labelled demo owner/workspace for the public demonstration rather than the owner's personal data. The sample dataset contains:

- a named sample professional profile with a clear "Demo — sample data" label;
- active sample Career, Client Acquisition, and Projects tracks;
- sample opportunities that link to real public pages or are clearly marked illustrative;
- a Box test folder containing only sample professional documents;
- no real contact addresses, private files, tokens, or personal history.

The Box folder is populated through the real connector after the human connects a test Box account. A seed must not create pretend Box file IDs or generated uploads.

Add an operator-only reset procedure. Reset local sample data by restoring the dedicated demo database snapshot and restarting the service. Uploaded Box files must be removed or versioned through Box's own interface; the app does not delete them through the connector. The runbook must state that distinction.

## 9. Migration and recovery

### 9.1 Preconditions

No Sprite provisioning or data cutover occurs until the organization has an active payment method and the operator has completed Gate 0 in [plan.md](plan.md). Check with the Fly CLI; do not infer billing status from a successful login.

### 9.2 Backup

Before cutover, stop new writes and run a consistent SQLite backup on the Fly Machine. Record:

- source commit and deployment URL;
- database checksum and critical row counts;
- generated-file inventory count and total size;
- encryption environment variable names (not values);
- backup timestamp.

Transfer the backup and files to the Sprite's `backups/` and `data/` paths. Verify permissions so the Sprite service user can read/write only the application data it needs.

Restore the backup into a scratch database before replacing the active database. Check integrity, critical counts, and owner credential presence. Only then switch the Sprite service to the migrated database.

### 9.3 Cutover

1. Stop or disable writes on the Fly Machine to prevent split-brain.
2. Ensure the Sprite worker is not processing old queue work during the database copy.
3. Copy the SQLite database and generated files into the configured data directory.
4. Restart the Sprite service with the final migration schema applied.
5. Sign in, open existing records, run a read-only query, and verify counts.
6. Enable connector operations only after the operator has connected and scoped them.
7. Start/enable the scheduled automation only after a manual discovery check works.
8. Keep the Fly deployment stopped until the Sprite passes wake, restart, and connector verification. Retire it only with an explicit recorded decision.

### 9.4 Checkpoints and rollback

Take a Sprite checkpoint before the database migration and before any dependency or filesystem change that could affect the application. A checkpoint captures the Sprite filesystem, but it is not a backup of Box documents.

If the migration fails, stop Sprite writes, restore the Sprite checkpoint or the verified backup, and either reactivate the untouched Fly fallback or repeat from a clean backup. Never merge a divergent Sprite database into the Fly database. Writes must remain on one active deployment.

## 10. Security, errors, and observability

- All workspace APIs require the existing owner session and CSRF validation for mutations.
- Connector keys remain in the Fly organization. The Sprite resolves gateway routes at runtime and never constructs provider authorization headers.
- The readiness and receipt APIs are authenticated and return only defined, redacted fields.
- Provider error messages are translated into safe codes and actionable states before display. Do not render provider payloads or paths.
- The scheduled command and worker log identifiers, status, provider, operation, and durations, not raw queries, private file names, tokens, or response bodies.
- The Sprite service uses only the application port. Do not expose a database port or an arbitrary command endpoint for automation.
- Do not add a Fly control token to the Sprite for the initial build. If in-app automation management is later required, use a separately scoped token and a documented least-privilege decision.
- The agent continues to require human approval before external action. The new automation only queues discovery work under existing policies; it is not an autonomous outbound or submission path.

## 11. Test and verification design

### 11.1 Unit and component tests

- Durable-root validation accepts `/data/prospect-radar` with root `/data` and `/home/sprite/prospect-radar/data` with root `/home/sprite`; it rejects traversal and prefix lookalikes.
- Runtime readiness marks missing connector states as setup, not connected, and exposes no secrets.
- Connector-subset discovery requests only the configured names.
- Receipt aggregation includes evidence/version and upload state, keeps fixture labels, and redacts raw errors and provider links.
- The radar-cycle ID key is stable per local date and track and differs across dates.
- Two concurrent claims allow exactly one job lease.
- UI tests for the readiness card and receipt labels cover ready, setup, restricted, reauthorization, unavailable, and no-output states.

### 11.2 Automated checks

Run the project's typecheck, unit test suite, end-to-end test suite, and production build after each relevant change. Add focused tests where the new paths are touched. Do not replace the existing security and workflow tests.

### 11.3 Live verification record

Live verification cannot be replaced by a green unit suite. Record a dated, redacted document under `docs/verification/` after the Sprite is funded and connectors are connected. It should include:

- Sprite name, organization, service URL, and deployment commit;
- Box connection state and a read/upload/retrieve round trip;
- Tavily discovery result with a public source and usage record;
- Gemini generation state if connected;
- the automation name, wake result, and resulting durable run;
- sleep/restart recovery result;
- worker concurrency result;
- secrets/redaction review.

The record may link to screenshots and platform CLI output. It must not include credentials, session cookies, private Box links, or personal contact details.

## 12. Out of scope and unresolved dependencies

- Multi-tenant accounts, separate demo tenants, and managed databases.
- Rebuilding the agent runtime or replacing SQLite.
- New connector support beyond the already implemented providers.
- Autonomous outbound email, applications, or submissions.
- A custom image registry pipeline; source deployment is sufficient for this single-user hackathon build.
- A custom heartbeat table, unless a real worker-health requirement proves that the existing job timestamps are insufficient.

Unresolved external dependencies remain:

1. The target organization needs a payment method before Sprites can be used.
2. A human must authorize Box, Tavily, and optionally Gemini/GitHub in the dashboard and scope the grant to the named Sprite.
3. The final Box test account and demo workspace must be chosen.
4. The Sprite CLI's exact automation flags and service environment-setting commands are validated when provisioning becomes available. The design's command shapes are intent, not a tested CLI transcript.

## 13. Review request

Please review this design against the approved requirements and plan.

- Reply **approve design** to approve it and proceed to the ordered task list.
- Name the section and change needed if you want a different approach.
- Review ID: `spec-design-review`
