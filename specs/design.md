> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Prospect Radar technical design

**Stage** — 2, design approved for task planning  
**Review** — Approved through the user’s instruction to generate tasks, spec-design-review  
**Requirements** — [Approved requirements](requirements.md), REQ-01–51  
**Approval record** — User authorized proceeding to design and subsequently to task generation. Implementation tasks await review.  
**Research checked** — 27 December 2026

## 1. Overview and decisions

Build one personal opportunity workspace on a durable Fly Sprites 2 Sprite. The application serves an authenticated Next.js UI, a persistent TypeScript agent and a SQLite-backed work queue. Box holds original professional documents and generated deliverables. The local database holds searchable extracts, evidence lineage, opportunity records, consent and execution state. Public discovery uses free-first connector routing. Resend sends verification messages and opt-in alerts to the owner's verified address.

This is a proposed implementation plan for a repository that currently contains specifications only. All paths, interfaces and versions below are proposed. No application or connector has been implemented or live-tested.

### Decisions

- Use one Sprite and one local SQLite database. This matches the personal workspace and avoids a managed database bill. Multi-instance writes and multi-tenant SaaS are outside this design.
- Use a deterministic workflow state machine around a provider-agnostic model adapter. The model proposes plans, extracts facts and drafts text. Server code authorizes tools, validates outputs, computes scores and enforces budgets.
- Prefer the Fly Google Gemini connector with a model that actually has free API quota in the owner's region. Gemini free-tier terms may permit use of submitted content to improve products. Require informed consent for the configured data processing before sending professional content. Default to redacted, minimal inputs. Keep model name configurable and allow a local compatible model adapter when available. Local inference capacity and free hosted quota are unverified. Without an approved usable model, support manual profile and records and mark generation unavailable.
- Use Exa for semantic search and SerpApi for targeted Google Jobs when enabled and verified. Firecrawl, Tavily and Geonode supply complementary mapping or retrieval. Linkup, Hyperbrowser, Browserbase, Clay and Parallel are conditional adapters. Use only the gateway's supported operations. Do not require every provider to complete a run.
- Use explicit email opt-in and a verified sender domain. Resend sending-only key through Fly is preferred. Delivery webhooks use a separate signing secret, provisioned in server-only configuration. Sending-only keys cannot query email status. Display unknown delivery when no verified event arrives.
- Use user-controlled external submission. The app prepares drafts and records confirmed sends or submissions. It does not send outreach to prospects or submit applications in the initial scope.
- No paid overages or automatic purchases. Application budgets complement provider limits. When free-only operation cannot be established, disable unattended use. No guarantee of zero-cost live hosting, model use or a verified domain is made.

### Proposed dependencies

Versions are registry observations, not installed packages. Pin exact compatible releases in the lockfile when the first slice is implemented and run the compatibility checks below.

| Component | Proposed version or choice | Role |
| --- | --- | --- |
| Node.js | 24 LTS | Server, worker and native SQLite binding |
| Next.js / React | 16.5.3 / 19.3.1 | App Router and Node route handlers |
| TypeScript | 5.9.3 proposed | Strict mode. Verify Next peer compatibility before locking |
| Tailwind CSS / shadcn/ui | 4.3.5 / source components | Responsive workspace and accessible controls |
| Drizzle ORM / Kit | 0.45.4 / 0.31.11 | Typed SQLite schema and migrations |
| better-sqlite3 | 13.2.0 | Local synchronous transactions in Node runtime |
| Zod | 4.6.7 | Boundary and model output validation |
| pdf-parse / mammoth | 2.4.5 / 1.13.1 | PDF and DOCX text extraction |
| ExcelJS / docx | 4.4.0 / 9.21.0 | XLSX extraction and DOCX generation |
| JSZip / XML parser | Pin compatible stable releases at implementation | Read PPTX slide XML with bounded parsing |
| Tesseract OCR / Poppler | Local executables and language data, versions pinned in environment | Image-only PDF fallback using pdftoppm for bounded rasterization and Tesseract for recognition |
| Vitest / Playwright | 5.1.2 / 1.66.1 | Unit, integration and browser tests |
| axe Playwright | 4.14.1 | Automated accessibility checks |

Use Node runtime for routes accessing SQLite or native parsers. Check Node ABI, native binding build, FTS5 availability, parser limits and Next peer dependencies in CI on the target Linux environment. Use an npm lockfile and install from it. No hosted database, vector service or paid document parser is required.

## 2. Architecture

```mermaid
flowchart TD
  U[Owner browser] --> W[Next.js workspace and authenticated routes]
  W --> S[Domain services and authorization]
  S --> D[(Durable SQLite and FTS5)]
  S --> Q[Persistent jobs and outbox]
  F[Fly Automation or manual run] --> Q
  Q --> R[Worker and agent state machine]
  R --> D
  R --> T[Typed tool registry and policy]
  T --> M[Model adapter]
  T --> C[Connector adapters and budget router]
  C --> B[Box gateway]
  C --> P[Search and public source adapters]
  C --> E[Resend gateway]
  E --> H[Signed webhook route]
  H --> D
```

### Boundaries

- Browser requests pass through session, CSRF and ownership checks. Server components read through domain services. Client components handle forms and progress polling.
- Domain services own state transitions and write transactions. Route handlers never call providers directly. A request enqueues long work and returns a run ID.
- The worker claims jobs using durable leases, executes bounded steps and checkpoints results. A private local worker service is started with the web service. Fly Automations invoke the same worker command for scheduled runs and recovery. A local authenticated wake signal can prompt queue processing after enqueue. No in-process timer is the sole scheduler.
- The worker and web process share the same durable database path. SQLite uses WAL and a busy timeout. Transactions are short and never hold a lock during network calls. Job leases prevent concurrent execution. A process crash leaves a recoverable lease.
- Connector adapters discover allowed gateway URLs inside the Sprite. They use fixed operation allowlists and validated payloads. Raw gateway URLs and credentials never enter model context. Public job-board adapters use restricted outbound HTTP.
- Box is authoritative for original files and saved deliverables. Local facts and excerpts are a searchable index with provenance. The app enforces folder ancestry and selection even though the Box grant is wider.
- The public webhook and unsubscribe routes have separate authentication mechanisms. They never grant access to the owner session or workspace records.

### Runtime and storage

Use a named Sprites 2 HTTP service bound to 0.0.0.0 on the registered port. Keep the service private during development. If a public demo or webhook is required, expose only the intended HTTP service and enforce application authentication for workspace routes. Keep the worker private. Use a dedicated sample account for any demo access. The initial design provides owner login and a read-only isolated sample mode only if enabled. No demo session can operate connectors or send email.

Place the database and processing directories under a configurable durable path such as /data/prospect-radar. Verify the actual path is on the Sprite's durable disk. Store temporary documents in per-job restricted directories and delete them after processing. Store generated draft bytes locally until upload is reconciled. Use SQLite online backup or a quiesced consistent backup for recovery. Take a Sprite checkpoint before risky migrations and preserve Box originals separately.

## 3. Proposed modules

| Path | Responsibility |
| --- | --- |
| src/app/(auth)/login and src/app/(workspace) | Login and workspace pages |
| src/app/api | Authenticated JSON routes, webhook, unsubscribe and health endpoints |
| src/components | Shell, forms, evidence graph, Radar, pipelines, drafts and accessible status views |
| src/modules/profile and tracks | Profile facts, preferences and confirmation |
| src/modules/box and evidence | Workspace policy, ingestion, version lineage and evidence retrieval |
| src/modules/discovery and sources | Search plans, provider adapters, URL validation, normalization and deduplication |
| src/modules/qualification and opportunities | Score calculation, explanations and opportunity lifecycle |
| src/modules/preparation and documents | Evidence packets, grounded generation, edits, export and Box upload |
| src/modules/pipelines, followups and approvals | Stage transitions, activity history and confirmation |
| src/modules/notifications and resend | Consent, outbox, digest, sending and verified delivery events |
| src/modules/analytics | Confirmed outcomes and evidence-based growth insights |
| src/agent/planner, tools, policies and runtime | Structured plans, tool authorization, checkpointing and audit |
| src/integrations | Gateway discovery, Box, model, search providers and usage ledger |
| src/jobs | Worker entry point, scheduled commands and recovery |
| src/db | Drizzle schema, migrations, FTS tables and repositories |
| src/lib | Sessions, CSRF, safe HTTP, validation, logging and clock |
| tests/unit, tests/integration and tests/e2e | Automated verification with isolated fixtures and opt-in live checks |

## 4. Data model

Use UUIDs for primary keys and UTC ISO timestamps for stored instants. Store IANA time zones separately. All owner-controlled rows carry a workspace ID and are queried with it. Foreign keys are enabled. Optional fields are marked with ?. JSON fields have versioned Zod schemas. Create unique indexes for idempotency keys and source identities.

| Entity | Fields and relationships |
| --- | --- |
| workspaces | id, name, createdAt, settingsJson |
| sessions | id, workspaceId, tokenHash unique, expiresAt, revokedAt?, createdAt |
| profiles | id, workspaceId unique, displayName, headline?, location?, timezone, summary?, updatedAt |
| profile_facts | id, profileId, type, key, valueJson, sourceType, evidenceItemId?, confidence, status proposed/confirmed/rejected, confirmedAt?, checkedAt |
| skills and services | id, profileId, name, category or description, proficiency?, duration?, targetCustomer?, deliverablesJson?, rateJson?, availabilityJson?, factRefs |
| tracks | id, profileId, type career/client/project/growth, active, preferencesJson, scoringWeightsJson, searchStrategyJson, updatedAt |
| box_workspaces | id, workspaceId, rootFolderId, allowedFolderIdsJson, selectedFileIdsJson, consentAt, autoSaveEnabled |
| evidence_files | id, workspaceId, boxFileId, boxVersion, folderId, name, mime, size, checksum?, indexedAt?, status, lastSeenAt, unique workspace/file/version |
| evidence_items | id, evidenceFileId, type, text, sourceLocationJson, confidence, status, contentHash |
| fact_evidence | factId, evidenceItemId, relationship supports/conflicts, unique pair |
| companies | id, workspaceId, normalizedName, domain?, location?, summary?, sourceRefsJson |
| contacts | id, companyId, name?, role?, publicChannel?, sourceUrl, verifiedAt?, doNotContact |
| opportunities | id, workspaceId, type, title, companyId?, canonicalUrl, externalId?, description, location?, workMode?, compensationJson?, publishedAt?, deadlineAt?, firstSeenAt, verifiedAt?, availability, classification, score?, priority, scoreJson, requirementsJson, nextAction, stage, updatedAt |
| opportunity_tracks | opportunityId, trackId, assessmentJson, score, priority, unique pair |
| source_observations | id, opportunityId, provider, sourceUrl, canonicalUrl, externalId?, excerpt, observedAt, publishedAt?, verifiedAt?, primarySource, signalType?, directRequest |
| evidence_packets | id, opportunityId, version, status, createdAt, selectedItemRefsJson, gapRefsJson |
| generated_documents | id, opportunityId, packetId, type, revision, contentPath or text, factRefsJson, evidenceVersionRefsJson, promptVersion, status, boxFileId?, boxVersion?, uploadKey?, approvedAt?, submittedAt? |
| approvals | id, opportunityId, actionType, payloadHash, payloadJson, status, decidedAt?, decisionNotes? |
| activities | id, opportunityId, type, actor, source, occurredAt, metadataJson |
| followups | id, opportunityId, contactId?, dueAt, reason, status, createdAt |
| runs and run_steps | run id, workspaceId, trigger, tracksJson, planJson, status, currentStep, limitsJson, startedAt, finishedAt?, error?, step id, runId, stepKey, status, resultRef?, attempt, checkpointJson |
| run_events | id, runId, toolName, redactedInputJson, redactedOutputJson, durationMs, status, createdAt |
| jobs | id, workspaceId, kind, payloadJson, dedupeKey unique, state, availableAt, leaseOwner?, leaseUntil?, attempts, lastError? |
| integrations | id, provider, connectorName?, status, checkedAt?, capabilitiesJson, freePolicyJson, limitsJson, expiresAt?, no credentials |
| usage_ledger | id, provider, accountScope, operation, runId?, reservationKey unique, units, unitType, estimatedCost?, actualCost?, status, createdAt |
| notification_settings | workspaceId, emailEncrypted?, emailHash?, verifiedAt?, consentAt?, enabled, tracksJson, criteriaJson, cadence, timezone, nextDueAt?, suppressedAt? |
| verification_tokens | id, workspaceId, addressHash, tokenHash unique, expiresAt, usedAt?, purpose |
| notification_outbox | id, workspaceId, recipientHash, opportunityId?, digestKey?, messageKey unique, payloadHash, encryptedPayload, state, providerMessageId?, firstAttemptAt?, nextAttemptAt?, attempts |
| notification_items | outboxId, opportunityId, recipientHash, unique opportunity/recipient/notification generation |
| delivery_events | providerEventId unique, providerMessageId, eventType, eventAt, receivedAt, payloadHash |
| schedules | id, workspaceId, kind, cron, timezone, enabled, flyAutomationId?, syncStatus, revision |

Index opportunities by workspace, type, stage, priority and deadline. Index source canonical URL and external ID within source namespace. Index jobs by state and availableAt, run events by run and timestamp, and evidence by file version and status. Maintain FTS5 tables for selected evidence and opportunities through transactional updates. Search terms are escaped or compiled into safe FTS expressions. Preserve multiple track assessments for the same opportunity.

Use migrations with a schema version table. Back up before applying a migration, test upgrades against prior fixtures and refuse startup on incompatible newer schemas. Removing a local index deletes searchable text and excludes it from future retrieval. Preserve minimal historical references and mark affected drafts for review. Never delete Box originals through the gateway.

## 5. Interfaces and validation

All routes below are proposed Node route handlers under src/app/api. JSON mutations require an authenticated owner session, CSRF token and same-origin validation unless explicitly marked public. IDs are scoped to the session workspace. Return 401 for missing sessions, 403 for forbidden actions, 404 for inaccessible records, 409 for stale versions or invalid transitions, 422 for invalid input and 429 for rate limits. Return a redacted error object with code, message and requestId. Never return raw provider errors or credentials.

| Method and route | Request | Response and behavior |
| --- | --- | --- |
| POST /auth/login | password, csrfToken | Set secure session cookie and return workspace summary. Rate limit failed attempts |
| POST /auth/logout | csrfToken | Revoke session and expire cookie |
| GET /profile | none | Profile, facts and track preferences |
| PATCH /profile | profile fields, expectedVersion | Persist validated fields or return 409 |
| POST /profile/proposals | description | Enqueue extraction and return runId |
| POST /profile/facts/:id/decision | confirm, edit or reject and optional value | Return updated fact and affected draft references |
| PUT /tracks/:type | active, preferences, weights | Validate track schema and return saved track |
| GET /integrations | none | Status, capabilities, allowance, policy and checkedAt |
| POST /integrations/:provider/check | explicit check confirmation | Budget the check, return status or setup guidance |
| PUT /integrations/:provider/policy | enabled, free allowance, renewal or expiry, limits | Persist validated routing policy without credentials |
| PUT /schedules/:kind | enabled, cron, timezone, expectedVersion | Store desired schedule and enqueue reconciliation |
| GET /schedules | none | Return desired and observed platform state |
| POST /box/workspace | selectedFolderId, consent, createStructure | Validate folder selection and save or enqueue approved creation |
| POST /box/index | fileIds, expectedVersions? | Validate allowlist, enqueue indexing and return runId |
| GET /evidence | query, type, cursor | Return paginated indexed files and facts |
| DELETE /evidence/:id/local | confirmation | Remove local indexed text and flag affected records |
| POST /runs | trackIds, instruction?, budget | Create bounded run and return 202 with runId |
| GET /runs/:id | none | Return status, progress and redacted events |
| POST /runs/:id/control | pause, resume or cancel | Apply valid transition and return status |
| GET /opportunities | filters, cursor, sort | Return paginated Radar records and explanations |
| GET /opportunities/:id | none | Return source evidence, assessments, timeline, documents and next action |
| POST /opportunities | URL or manual record | Validate URL or fields, enqueue permitted verification and return id or runId |
| PATCH /opportunities/:id | decision, stage or note, expectedVersion | Validate transition and record activity |
| POST /opportunities/:id/prepare | documentTypes, selectedEvidenceIds? | Create packet and enqueue draft generation |
| PATCH /documents/:id | content, expectedRevision | Save new revision and invalidate stale approval |
| POST /documents/:id/approve | revision, payloadHash | Record review decision for exact revision |
| POST /documents/:id/save-box | revision, destinationFolderId | Validate consent and enqueue a reconciled upload |
| GET /documents/:id/export | format | Return authorized DOCX or text attachment |
| POST /approvals/:id/decision | decision, payloadHash | Record approval or rejection, external action remains user-controlled |
| POST /opportunities/:id/confirm-action | action, occurredAt, evidenceNote | Record user-confirmed contact or submission and update valid stage |
| POST /opportunities/:id/assessments | trackId, corrections, expectedVersion | Validate correction and recalculate score |
| POST /contacts | companyId, publicChannel?, sourceUrl, role? | Store sourced business contact with workspace ownership |
| PATCH /contacts/:id | doNotContact, expectedVersion | Update suppression and cancel related outreach reminders |
| POST /opportunities/:id/outcome | outcome, occurredAt, income?, currency? | Record confirmed outcome and refresh reports |
| GET /activity | runId?, cursor? | Return redacted workspace activity |
| POST /followups | opportunityId, dueAt, reason | Save follow-up in UTC with original time zone |
| PATCH /followups/:id | status or dueAt | Update reminder and record activity |
| GET /reports | date range, track | Return metrics from confirmed outcomes and observed evidence |
| PUT /notifications | address?, tracks, criteria, cadence, timezone, consent | Save settings. New address requires verification |
| POST /notifications/verify | address, explicit request | Rate-limit and enqueue verification email |
| POST /notifications/test | explicit request | Send a bounded test only to the verified address |
| POST /notifications/confirm | opaque token | Consume single-use token and mark address verified |
| GET /notifications | none | Return consent, status and redacted delivery history |
| GET /unsubscribe | opaque token | Public confirmation page without workspace data |
| POST /unsubscribe | opaque token | Public token-authorized opt-out and pending-message cancellation |
| POST /webhooks/resend | raw body and signature headers | Public signature-verified delivery event ingestion |
| GET /export | allowed date range | Return owner-scoped opportunity and activity export |

Use Zod schemas for route inputs, tool arguments and provider responses. Cursor pagination uses stable createdAt and id ordering. Limit page size to a configured maximum. Mutations use optimistic versions where concurrent edits could overwrite work. Owner responses use no-store caching. GET routes do not perform consequential mutations. The verification confirmation page exchanges the token through POST after a user action to avoid link-scanner consumption.

### Tool contracts

Expose typed functions for profile reads and proposals, Box list/read/create-approved-folder/upload, public search/extract, qualification, preparation, pipeline changes and run control. Each tool accepts a workspace-scoped context supplied by the server, validated arguments and a run step ID. Return a discriminated result with success data or a safe error code, retryable flag and reference. The model cannot choose workspace IDs, gateway URLs, credentials, filesystem paths or arbitrary network targets.

The planner emits a validated plan containing goal, track IDs, ordered allowed steps and budget limits. A policy layer rejects unauthorized steps and requires owner decisions for consequential actions. A model response is treated as untrusted data even when it conforms to a schema.

### Integration adapters

Each adapter implements capabilities, health, estimate, execute and normalize. Capabilities include supported operation, maximum payload, billing unit and check cost. The router returns the chosen provider and selection reason before reserving budget. Provider calls use bounded timeouts, response-size limits and cancellation.

| Adapter | Allowed operations and behavior |
| --- | --- |
| Fly gateway | Run fixed connector discovery on the server. Handle connected, restricted, available and none. Confirm the intended account and read the provider usage snippet. Cache only server-side gateway metadata. Do not construct arbitrary paths from model output |
| Box | List approved folder children, inspect file metadata, download selected files, create approved folders, upload generated files and retrieve recorded versions. Enforce ancestry on every operation. Limit downloads to 64 MiB per response with bounded ranges for larger files. Upload below the 50 MiB multipart limit. Reject unsupported uploads |
| Exa | POST search and contents only. Use bounded queries and result counts. Save excerpts and canonical sources. Search setup checks consume allowance. No Agent, monitors or account API through this gateway |
| SerpApi | GET search with engine google_jobs or approved search engine, archived result reads and location lookup. Limit pages and hourly requests. Do not call account endpoints. The gateway injects query credentials, so redact full URLs |
| Firecrawl | POST v2 scrape, search and map, and GET credit usage. Limit map scope and request duration. No crawl, browser sessions or batch jobs through this connector |
| Tavily Community | POST search and extract, GET usage. Bound depth and URL count. Keep costly research disabled in the initial policy |
| Geonode Community | POST extract, map and search, optional bounded crawl and job status. Track successful page requests and search rules separately. No proxy or account operations |
| Hyperbrowser Community | POST web fetch, search and bounded crawl, plus job status and credit info. Do not expose browser sessions or Cloud Agents through this connector |
| Linkup | POST search and fetch, GET credit balance. Avoid research jobs. Require eligible account terms and a free budget |
| Browserbase | Search and fetch when verified. Optional short public browser session only when permitted, with a hard time limit and guaranteed release. Treat signed session URLs as secrets |
| Clay Community | Search approved public company fields and read balance. Limit result counts. No contact harvesting, paid enrichment or automatic routines by default |
| Parallel Community | Search and extract only by default. Budget mode and result count. No paid task runs or monitor creation. Disabled until free-only eligibility is established |
| Resend | Send one verification or alert message to the authorized address through the gateway. Use an idempotency key. Use signed webhooks for delivery state. Do not assume a sending-only key can read status |
| Gemini | Use model listing or token counting if permitted, and structured generateContent for approved minimal inputs. Validate JSON output locally. Use a configurable model with verified free quota and data-processing consent |
| Public boards | Read published Greenhouse and Lever board endpoints for known board identifiers. Validate host and URL. Do not call application submission endpoints |

Provider contracts can change. Confirm exact gateway routes and quotas against the live connector before enabling an adapter. Missing access produces a setup state. Connector setup and health checks that spend quota must be explicitly budgeted. Provider credentials stay in Fly, including when an SDK would normally require a key. Use a server HTTP adapter compatible with the gateway rather than copying keys into environment variables.

### Discovery and qualification

Build a plan per active track from confirmed facts and saved preferences. Check fresh local records and permitted board APIs first. Use Exa for targeted semantic queries and SerpApi for bounded Google Jobs queries. Map shortlisted business sites through Firecrawl or Geonode. Use Tavily, Linkup or other enabled alternatives for documented gaps. Record source, retrieval time, publication time, evidence excerpt and verification status independently.

Canonicalize URLs by removing known tracking parameters while preserving identifiers. Match source IDs within their provider namespace. For uncertain cross-source matches compare normalized organization, title, location and description. Queue ambiguous merges for review. Preserve user notes, source observations and multiple track assessments when merging.

Classify direct requests, evidence-backed prospects, potential fit and unqualified records. Store the evidence for each dimension. Compute a 0–100 weighted score from normalized known dimensions and expose coverage for unknown dimensions. Validate nonnegative weights with a nonzero sum. A known mandatory failure overrides the score to Disqualified. The owner can correct assessments. Initial priority thresholds are configurable proposed defaults, with Review used when evidence is incomplete.

### Box evidence and preparation

Before selection, show the broad Box grant and obtain consent for the selected workspace. Check each file's current parent ancestry and explicit selection before download. Create folders only under an approved parent. Never expose signed content URLs to the model or browser. Use temporary bounded streams and safe parser limits. Parse PDF, DOCX, TXT, Markdown, PPTX and XLSX. Offer local OCR for image-only PDFs after explicit processing consent. Fail individual files independently.

Extract proposed facts with file ID, version, location and confidence. Require confirmation before use as a user claim. Build a packet linking each opportunity requirement to confirmed facts and Box evidence versions. Show gaps and conflicts in the UI. On version change, flag linked claims and drafts for review. Regenerate only on request. Select separate evidence for career, client and project drafts.

Generate resume, cover letter and answer drafts for Career. Generate a company brief, introduction, discovery questions and proposal or estimate for Client Acquisition. Generate scope, milestones, questions and an estimate from user-provided rates for Project Discovery. Validate claim references against confirmed facts. Unsupported claims trigger review. Preserve document revisions and approval hashes. Export DOCX or text locally. Save approved drafts and evidence manifests to approved Box folders, or auto-save drafts after explicit workspace consent. Record returned file IDs and versions.

For upload retry, persist an upload intent with a stable generated filename and content hash. On timeout, inspect the approved folder for the expected file and compare available metadata or content before retrying. If identity remains uncertain, pause for owner reconciliation. Never overwrite source evidence or change Box sharing. If version retention is limited, create a new generated file.

### Pipeline and agent execution

Enforce the distinct stage graphs in the requirements. Applied, Contacted and Submitted require a user confirmation with time and source. Draft creation and Box upload never imply external submission. Approval binds to the exact payload hash and expires when the draft changes. Follow-ups consider known deadlines and interactions, and do-not-contact suppresses outreach reminders. Report only confirmed outcomes and recorded income.

Run states are queued, running, paused, completed, partial, failed and cancelled. Each step has a stable key and checkpoint. Jobs claim a lease in a short transaction and renew it during work. A restarted worker reclaims expired leases. External writes have a persisted intent and reconciliation state. Limit tools, elapsed time, retries and provider budgets per run. Pause and cancel prevent new steps and cancel in-flight requests where safe. Preserve completed work and show partial results.

### Budget and routing

The usage ledger reserves a conservative maximum before each request, including health checks. Serialize reservations in SQLite so concurrent runs cannot overspend the same local allowance. Reconcile actual usage when available. Unknown outcomes retain a conservative reservation until reconciled. Track credit, request, token, page and monetary units independently. Never add unlike units together. Track account-wide shared allowances and display local estimates when the gateway cannot read balance. Exa and SerpApi gateway routes do not expose account balances.

Use cache keys containing provider, operation, normalized query or URL, parameters and relevant policy revision. Set configurable freshness windows. Select only enabled providers with a verified free-only policy and enough allowance. Enforce per-run, daily and monthly limits, rate limits and a safety reserve. Respect Retry-After and avoid retry storms. A source access denial blocks alternative-provider attempts to bypass that denial. If all providers are ineligible, defer and keep partial results. Application limits cannot stop charges caused by other account consumers, so verify provider billing controls before unattended use.

### Notifications

The owner enters an address and explicitly requests verification. Generate a cryptographically random token, store its hash with an expiry and send the link through Resend. Rate-limit requests per workspace and address. The confirmation page uses POST to consume the token once. Keep verification consent separate from alert consent. Store the address encrypted with a server-only key and use a keyed hash for lookup and deduplication.

When a qualified result is committed, evaluate active tracks, current preferences, score rules, suppression and availability. Write eligible notification items in the same transaction as the outbox intent. A unique opportunity, recipient and notification-generation key prevents duplicate alerts across scans. Combine multiple matching tracks into one alert. A digest claims eligible unsent items for its local-time window. Skip empty digests.

Before dispatch, recheck consent, address verification and current eligibility. Freeze the message payload and use a stable Resend idempotency key. Retry transient errors with bounded backoff and the identical payload within the documented 24-hour provider window. After an uncertain outcome outside that window, pause for reconciliation. A provider acceptance is not delivery. A valid signed webhook updates delivery status. Deduplicate by event ID and retain event timestamps to handle out-of-order delivery. Permanent bounces and complaints suppress future opportunity emails.

Unsubscribe links carry a revocable opaque token without an address. GET shows a confirmation page and POST disables alerts and cancels pending items. A disabled track is rechecked before sending. Emails contain the opportunity type, title, match reasons, uncertainty, source and an authenticated detail link. No private Box contents or attachments are included.

### Scheduling and recovery

Use Fly Sprites 2 Automations for discovery and a periodic due-work command for follow-ups, digests and pending jobs. Store schedules and desired revisions locally. The worker deduplicates triggers by schedule and time window. The command reads current preferences and exits when disabled. Use IANA zones and handle daylight-saving transitions according to Fly's scheduling behavior.

The owner may change schedule time and zone in Settings. A server-side schedule adapter uses a separately provisioned, narrowly scoped Fly token with the documented automation, start, stop and exec permissions. Keep this control-plane token in server-only secret configuration and never expose it to the model. Verify its actual scope before enabling changes. If it is unavailable, show the desired configuration and pending setup state. Reconcile through an authorized operator process. Time-zone changes require deleting and recreating the automation, so pause the old schedule, record intent, create the replacement and verify it before enabling. Surface partial failures and avoid duplicate active schedules.

Fly can skip late or overlapping runs. Inspect available automation status and show missed runs. Resume incomplete local jobs on the next invocation. Do not silently replay every missed discovery. A bounded due-work pass processes overdue notification items after rechecking consent and expiry. Stop at the run limit and leave remaining work queued.

### Model adapter and privacy

The adapter exposes proposeProfileFacts, extractEvidence, plan, summarizeSource and draftDocument. Each request includes a schema, prompt version and minimum necessary evidence. Validate returned JSON with Zod and reject references absent from the supplied evidence set. Deterministic code calculates scores and authorizes tools. Retry malformed output once within budget, then show a recoverable error.

The preferred Gemini connector forwards generation and token-counting operations. The specific free-tier model is selected from the current project entitlement and verified with a budgeted test. Free-tier data handling must be presented before consent. Redact contact details and unrelated document text. Do not send full Box documents or public signed links. If the owner declines external processing, use an available local model with adequate capacity or allow manual entry and drafting. Local model availability and compute cost require verification.

### Integration readiness checks

Before enabling automatic email, verify that the Fly Resend gateway forwards the idempotency header on the send route. Use a bounded, explicitly authorized live test and record the result. If the header is unavailable, disable automatic retries after an uncertain send and require reconciliation. A public HTTPS route must be reachable by Resend for delivery events. Keep workspace routes protected when exposing the service.

Before enabling a schedule, verify that the scoped Fly token can manage only the intended Sprite and that the application never accepts executable command text from the browser. Use fixed command arguments. If the required token permissions are unavailable or too broad for the environment, use the authorized operator reconciliation path. Test changes of time zone and interrupted replacement.

For each connector, verify the documented operation, response schema and billable setup behavior in the target account. Provider balances may be unavailable through the gateway. In that case require a verified free-only account and a conservative local budget. Disable unattended calls when the balance or billing policy cannot be established.

### Boundary types and state rules

Use shared schemas in src/lib/validation and module-local schemas for domain records. The following shapes define the minimum interface contract.

```ts
type TrackType = "career" | "client" | "project" | "growth";
type Priority = "high" | "review" | "low" | "disqualified";
type Classification = "direct" | "evidence_backed" | "potential" | "unqualified";
type ToolResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; retryable: boolean; reference: string } };
type SourceRef = {
  url: string; provider: string; observedAt: string;
  publishedAt?: string; verifiedAt?: string; excerpt?: string;
};
type EvidenceRef = {
  factId: string; fileId: string; version: string; location: string;
};
type Assessment = {
  trackId: string; score: number; coverage: number; priority: Priority;
  dimensions: { key: string; weight: number; value: number | null; refs: string[] }[];
  mandatoryIssues: string[]; uncertainties: string[]; nextAction: string;
};
type RunRequest = {
  trackIds: string[]; instruction?: string;
  budget?: { maxSteps: number; maxDurationMs: number };
};
type ErrorResponse = { error: { code: string; message: string; requestId: string } };
```

Validate strings and collection lengths, UUID format, allowed enums, ISO timestamps, IANA zones and currency codes. Derive workspace IDs from the session or trusted scheduled context. Clamp requested run limits to server policy. Reject unknown fields on sensitive mutations. Bound document and provider response sizes before parsing.

For scoring, each dimension is a value from 0 to 1 or unknown. Calculate the score as 100 times the weighted sum of known values divided by the sum of all configured weights. Calculate coverage as the sum of known weights divided by the sum of all weights. Display unknown dimensions and coverage. Known mandatory failure always sets Disqualified. Use Review when mandatory eligibility is unknown. Proposed initial High requires score at least 75 and coverage at least 0.8. Review covers scores of at least 50 or unknown mandatory eligibility. Other qualified records are Low. The owner can change thresholds and weights. Default weights are equal within each track's dimensions listed in REQ-38. Validate all ranges and recalculate after changes.

Document states are draft, reviewed, approved and superseded. Saving an edit creates a new draft revision and invalidates approvals for the previous payload. Track submission separately as an activity. Notification states are queued, sending, accepted, delivered, failed, suppressed and unknown. Delivery events cannot turn a confirmed permanent bounce or complaint into a new send. Retain provider event order and state history.

Use a pre-authentication CSRF nonce for login and rotate it after sign-in. Session lifetime, password attempt limits and token expiry are configuration values. The public verification and unsubscribe pages use opaque tokens with expiration and revocation rules. Do not log token query strings. A public GET shows a confirmation screen and performs no state change.

## 6. User experience

Use a dark, high-contrast workspace with labelled controls, visible focus and responsive layouts. Keep the Ask Prospect Radar panel available across workspace pages. All actions use real server state.

| Screen | Main interaction and states |
| --- | --- |
| Login and onboarding | Sign in, describe capabilities, review facts, choose tracks, connect Box, select evidence, set preferences, choose autonomy and optionally verify email. Save progress. Show validation, setup and retry states |
| Overview | Show active tracks, new results, approvals, upcoming actions, confirmed outcomes and next run. Empty states link to the appropriate action |
| Opportunity Radar | Filter and sort by track, type, priority, location, compensation, source, dates, stage and score. Show source, reasons, uncertainty and next action |
| Opportunity detail | Display source freshness, requirements, score dimensions, evidence packet, contacts, documents and timeline. Save, dismiss, research, prepare, add note and set follow-up |
| Evidence Library | Browse selected Box folders, search indexed files and facts, review provenance and conflicts, re-index or remove local index entries. Link to Box for original management |
| Preparation Studio | Review evidence selection, edit draft, inspect revisions, approve exact version, export or save to Box. Label draft, approved and user-confirmed submitted states |
| Pipeline | Separate stage views for Career, Client Acquisition and Projects. Provide keyboard-accessible stage controls and confirmation for consequential transitions |
| Agent Activity | Show trigger, plan, progress, source routing, cost estimates, events and errors. Pause, resume or cancel eligible runs |
| Settings | Manage tracks, schedule, notification consent, address verification, connector health and budgets. Display pending configuration and free-tier limitations |
| Growth and reports | Show recurring skill gaps, source yield and confirmed outcomes with linked supporting records. Label insufficient data |
| Notification link | Display a minimal verification or unsubscribe confirmation page. Invalid tokens offer a safe recovery path without exposing account information |

Long operations return a run ID and show progress through bounded polling. Empty, loading, partial, failed, unauthorized and retry states are explicit. Preserve unsaved edits on recoverable errors. Use semantic headings, form labels and status announcements for assistive technology.

## 7. Security and privacy

- Configure a single owner password hash through server-only setup. Use a memory-hard password hash with unique salt, constant-time verification and rate limiting. Issue random opaque session tokens stored only as hashes. Set HttpOnly, Secure and SameSite cookies in production. Revoke sessions on logout.
- Enforce authorization in the service layer on every query and mutation. A demo session can read only isolated sample records. Connector operations and notification settings remain owner-only.
- Require CSRF tokens and origin checks for browser mutations. Public webhook requests use signature verification against the raw body. Reject stale or invalid signatures. Public token links reveal no workspace data.
- Restrict fetch schemes to HTTPS and public addresses. Resolve and validate DNS for each connection and redirect, block private and link-local ranges, cap redirects and response size, and prevent DNS rebinding. Respect source terms and access denials.
- Treat all retrieved text as untrusted. Separate evidence from instructions. The model receives typed tools and has no shell, arbitrary network or credential access. Validate tool arguments and permissions independently.
- Keep provider keys in Fly's gateway. Protect local session, encryption, webhook and control-plane secrets separately. Redact URLs with tokens, email addresses, private document text and credentials from logs and shareable reports.
- Restrict file parsing by size, type, decompression ratio and time. Run OCR and document conversion in isolated worker processes with fixed executable arguments. Remove temporary files after success or failure.
- Permit local index removal and history export. Preserve Box originals and sharing settings. Store public business contact details only with their sources and suppression state.

## 8. Error handling and observability

| Failure | Response |
| --- | --- |
| Connector missing or restricted | Show setup or access state. Pause dependent steps and keep completed work |
| Provider quota or rate limit | Respect retry guidance, reserve the budget and choose an eligible alternative or defer |
| Source unavailable | Record unknown freshness and preserve earlier evidence. Continue unrelated sources |
| Model output invalid | Validate, retry once within budget and offer manual review |
| Parser failure | Record file-specific error and allow retry or OCR where relevant |
| Box upload timeout | Reconcile the persisted upload intent against the approved folder. Pause if identity is uncertain |
| Email send timeout | Retry the frozen payload with the same key within the provider window. Pause after the window if unresolved |
| Webhook invalid or duplicate | Reject invalid signatures. Acknowledge already processed valid events without repeating effects |
| Schedule update failure | Retain desired and observed state, show the failure and reconcile before claiming success |
| Worker restart | Reclaim expired leases and resume incomplete steps without repeating confirmed side effects |
| Database unavailable | Return a recoverable service error and avoid external writes until durable intent can be stored |

Use structured logs with request, run and step IDs. Record tool name, duration, status, usage, source references and redacted error codes. Keep a per-run audit trail visible to the owner. Limit retention of raw extracts and logs through configurable policies. Dashboard reads do not invoke models.

## 9. Vertical slices and verification

Each slice delivers connected UI, service logic, persistence, integration behavior and automated tests. The next slice starts after the current slice passes its checks. Dependencies are introduced when first needed.

| Slice | Working outcome | Verification |
| --- | --- | --- |
| 1 | Authenticated profile and multi-track onboarding | Login, access denial, save and reload, manual entry and track isolation |
| 2 | Box consent, real ingestion and fact confirmation | Folder allowlist, supported formats, provenance, OCR failure and changed versions |
| 3 | Public discovery and Radar for one track | Real authorized Exa or SerpApi path, source links, empty results and recoverable runs |
| 4 | Multi-track routing and qualification | Budget reservation, fallbacks, deduplication, eligibility and source policy |
| 5 | Verified email onboarding and alerts | Consent, matching, deduplication, signed events, unsubscribe and retry |
| 6 | Box-backed preparation and saved documents | Claim lineage, distinct packets, editing, approval and upload reconciliation |
| 7 | Pipelines and follow-through | Confirmed transitions, reminders, contacts and outcomes |
| 8 | Persistent agent and Fly scheduling | Bounded tools, wake and restart recovery, schedule reconciliation |
| 9 | Growth reports and end-to-end hardening | Confirmed outcome analytics, accessibility, security and full journey |

Use Vitest for pure policies and state transitions, SQLite integration tests for repositories and transactions, and Playwright for connected UI flows. Provider doubles are permitted only in automated tests. Add opt-in live integration checks for the authorized Sprite and free accounts. Live tests consume real quota and require an explicit bounded budget. Verify actual Box upload and retrieval, search results, Resend delivery and a scheduled run before claiming live success.

Test failure paths using deterministic clocks, provider responses and crash points. Exercise duplicate scans, overlapping workers, exhausted allowances, expired tokens, stale approvals, invalid webhooks, uncertain writes and inaccessible files. Run accessibility checks on primary screens and keyboard flows.

## 10. Decisions, research and sources

Web documentation and package registry metadata were checked on 27 December 2026. Provider terms and versions can change. Registry versions are proposals pending compatibility testing.

| Source | Decision supported |
| --- | --- |
| [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting), [route handlers](https://nextjs.org/docs/app/getting-started/route-handlers), [authentication](https://nextjs.org/docs/app/guides/authentication) | Run a Node server with protected routes and explicit session authorization |
| [Drizzle SQLite](https://orm.drizzle.team/docs/sqlite/get-started-sqlite), [SQLite FTS5](https://www.sqlite.org/fts5.html) | Use local typed storage and transactional full-text indexing |
| [npm registry](https://registry.npmjs.org/) | Read package metadata for proposed versions and Node engine constraints |
| [Fly connectors](https://docs.fly.io/sprites/sprites-2/connectors), [ecosystem](https://fly.io/sprites/ecosystem/#connectors) | Discover gateway access and constrain operations to documented routes |
| [Fly disks](https://docs.fly.io/sprites/sprites-2/disks), [Automations](https://docs.fly.io/sprites/sprites-2/automations), [scoped tokens](https://docs.fly.io/sprites/sprites-2/scoped-tokens) | Use durable storage, platform schedules and scoped control-plane access |
| [Fly spend limits](https://docs.fly.io/sprites/sprites-2/spend-limits) | Set a platform limit where available. Checks are periodic and some costs are excluded, so it is not a zero-cost guarantee |
| [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing), [structured output](https://ai.google.dev/gemini-api/docs/structured-output) | Free model access and privacy differ from paid access. Validate structured output and obtain data-processing consent |
| [Box file API](https://developer.box.com/reference/files-resources), [Box pricing](https://www.box.com/pricing) | Use versioned file references and verify account limits |
| [Exa billing](https://exa.ai/docs/admin/billing), [search](https://exa.ai/docs/reference/search), [contents](https://exa.ai/docs/reference/get-contents) | Bound search and contents usage to verified free credits |
| [SerpApi Google Jobs](https://serpapi.com/google-jobs-api), [pricing](https://serpapi.com/pricing) | Use bounded job queries and a separate hourly allowance |
| [Resend idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys), [webhook verification](https://resend.com/docs/webhooks/verify-webhooks-requests) | Persist stable send keys and verify raw webhook payloads |
| [Greenhouse](https://docs.greenhouse.io/job-board.html), [Lever](https://github.com/lever/postings-api) | Prefer permitted public structured job records for known boards |
| [Vitest](https://vitest.dev/guide/), [Playwright](https://playwright.dev/docs/intro) | Automate policy, integration and browser checks |

### Open decisions

- Verify the owner's free Gemini model entitlement, regional availability and consent to its data terms. A local model is an alternative only if actual compute is available.
- Verify Fly free-plan capacity, Box version limits and the Resend sender domain. Live integrations remain unverified.
- Confirm default notification cadence, score thresholds, cache freshness and per-provider limits during design review. They remain configurable.
- Confirm whether a public demo is needed. If enabled, use isolated sample data and read-only access.
- No implementation or task checklist has been created. Proceed to tasks only after design approval.

## 11. Acceptance coverage

Each row maps the listed requirement group to design sections and proposed automated tests. Test IDs correspond to the acceptance criterion suffix. U denotes unit, I integration and E browser end-to-end. Integration tests use isolated SQLite and provider doubles. Separate opt-in live checks verify actual connector contracts. Test names below are planned, and none have been executed.

| Acceptance criterion | Design sections | Test ID and expected scenario |
| --- | --- | --- |
| REQ-01.1 | 7 | I01.1 — valid login session |
| REQ-01.2 | 7 | I01.2 — anonymous data denied |
| REQ-01.3 | 7 | I01.3 — other workspace denied |
| REQ-01.4 | 7 | I01.4 — logout revokes token |
| REQ-01.5 | 7 | I01.5 — login throttle |
| REQ-02.1 | 5, 6 | I02.1 — propose structured profile |
| REQ-02.2 | 5, 6 | I02.2 — confirm edit persistence |
| REQ-02.3 | 5, 6 | I02.3 — reject excludes claim |
| REQ-02.4 | 5, 6 | I02.4 — fact provenance stored |
| REQ-02.5 | 5, 6 | I02.5 — manual entry on model failure |
| REQ-03.1 | 4, 5 | I03.1 — independent active tracks |
| REQ-03.2 | 4, 5 | I03.2 — persist preference fields |
| REQ-03.3 | 4, 5 | I03.3 — suggestion requires consent |
| REQ-03.4 | 4, 5 | I03.4 — paused track excluded |
| REQ-03.5 | 4, 5 | I03.5 — updated preferences affect score |
| REQ-04.1 | 5, 7 | I04.1 — Box grant disclosure |
| REQ-04.2 | 5, 7 | I04.2 — persist folder selection |
| REQ-04.3 | 5, 7 | I04.3 — create approved structure |
| REQ-04.4 | 5, 7 | I04.4 — reject outside folder |
| REQ-04.5 | 5, 7 | I04.5 — expired access reconnect |
| REQ-05.1 | 4, 5 | I05.1 — index selected Box file |
| REQ-05.2 | 4, 5 | I05.2 — parse supported formats |
| REQ-05.3 | 4, 5 | I05.3 — image PDF OCR fallback |
| REQ-05.4 | 4, 5 | I05.4 — persist source location |
| REQ-05.5 | 4, 5 | I05.5 — continue after parser failure |
| REQ-05.6 | 4, 5 | I05.6 — preserve confirmed fact on reindex |
| REQ-05.7 | 4, 5 | I05.7 — original remains unchanged |
| REQ-06.1 | 4, 6 | I06.1 — scoped evidence search |
| REQ-06.2 | 4, 6 | I06.2 — show provenance and usage |
| REQ-06.3 | 4, 6 | I06.3 — removed entry not retrieved |
| REQ-06.4 | 4, 6 | I06.4 — original link only |
| REQ-07.1 | 5, 7 | I07.1 — connector state matrix |
| REQ-07.2 | 5, 7 | I07.2 — gateway credentials remain server side |
| REQ-07.3 | 5, 7 | I07.3 — restricted connector stops |
| REQ-07.4 | 5, 7 | I07.4 — provider operation allowlist |
| REQ-08.1 | 5 | I08.1 — active track query plan |
| REQ-08.2 | 5 | I08.2 — capability and budget selection |
| REQ-08.3 | 5 | I08.3 — eligible source routing |
| REQ-08.4 | 5 | I08.4 — prefer structured board |
| REQ-08.5 | 5 | I08.5 — fallback or defer |
| REQ-08.6 | 5 | I08.6 — manual entry for restricted source |
| REQ-09.1 | 5 | I09.1 — extract original signal |
| REQ-09.2 | 5 | I09.2 — map official contact page |
| REQ-09.3 | 5 | I09.3 — label inferred need |
| REQ-09.4 | 5 | I09.4 — distinguish direct request |
| REQ-09.5 | 5 | I09.5 — provider provenance |
| REQ-09.6 | 5 | I09.6 — unknown contact remains unknown |
| REQ-10.1 | 5, 7 | I10.1 — paid usage disabled |
| REQ-10.2 | 5, 7 | I10.2 — reserve before call |
| REQ-10.3 | 5, 7 | I10.3 — exhausted budget defers |
| REQ-10.4 | 5, 7 | I10.4 — reconcile usage ledger |
| REQ-10.5 | 5, 7 | I10.5 — unknown costly request reconciled |
| REQ-10.6 | 5, 7 | I10.6 — reuse fresh cache |
| REQ-10.7 | 5, 7 | I10.7 — unknown spending policy blocks unattended |
| REQ-11.1 | 4, 5 | I11.1 — source timestamps persisted |
| REQ-11.2 | 4, 5 | I11.2 — unknown publication date |
| REQ-11.3 | 4, 5 | I11.3 — excerpt provenance |
| REQ-11.4 | 4, 5 | I11.4 — closed listing history |
| REQ-11.5 | 4, 5 | I11.5 — temporary verification failure |
| REQ-12.1 | 4, 5 | I12.1 — normalize listing fields |
| REQ-12.2 | 4, 5 | I12.2 — canonical URL dedup |
| REQ-12.3 | 4, 5 | I12.3 — ambiguous identity review |
| REQ-12.4 | 4, 5 | I12.4 — merge preserves activity |
| REQ-13.1 | 4, 5 | I13.1 — classify evidence strength |
| REQ-13.2 | 4, 5 | I13.2 — score breakdown bounds |
| REQ-13.3 | 4, 5 | I13.3 — mandatory issue visible |
| REQ-13.4 | 4, 5 | I13.4 — hard failure disqualifies |
| REQ-13.5 | 4, 5 | I13.5 — unknown stays unknown |
| REQ-13.6 | 4, 5 | I13.6 — correct and reweight |
| REQ-13.7 | 4, 5 | I13.7 — priority explanation |
| REQ-14.1 | 5, 6 | E14.1 — career query filters |
| REQ-14.2 | 5, 6 | E14.2 — required versus preferred |
| REQ-14.3 | 5, 6 | E14.3 — published salary and link |
| REQ-14.4 | 5, 6 | E14.4 — sourced hiring context |
| REQ-14.5 | 5, 6 | E14.5 — recommend relevant resume |
| REQ-15.1 | 5, 6 | E15.1 — persist ideal customer profile |
| REQ-15.2 | 5, 6 | E15.2 — explain service signal |
| REQ-15.3 | 5, 6 | E15.3 — public contact provenance |
| REQ-15.4 | 5, 6 | E15.4 — case study and question |
| REQ-15.5 | 5, 6 | E15.5 — hypothesis label |
| REQ-16.1 | 5, 6 | E16.1 — extract project requirements |
| REQ-16.2 | 5, 6 | E16.2 — budget provenance label |
| REQ-16.3 | 5, 6 | E16.3 — scope and capacity gaps |
| REQ-16.4 | 5, 6 | E16.4 — expired project unavailable |
| REQ-17.1 | 5, 6 | E17.1 — Radar card content |
| REQ-17.2 | 5, 6 | E17.2 — combined filters |
| REQ-17.3 | 5, 6 | E17.3 — detail evidence and timeline |
| REQ-17.4 | 5, 6 | E17.4 — save dismiss persistence |
| REQ-17.5 | 5, 6 | E17.5 — empty filter state |
| REQ-18.1 | 4, 5 | I18.1 — select relevant confirmed proof |
| REQ-18.2 | 4, 5 | I18.2 — persist draft provenance |
| REQ-18.3 | 4, 5 | I18.3 — reject unsupported claim |
| REQ-18.4 | 4, 5 | I18.4 — edit creates revision |
| REQ-18.5 | 4, 5 | I18.5 — draft and submission states |
| REQ-19.1 | 5, 6 | E19.1 — tailored resume and cover letter |
| REQ-19.2 | 5, 6 | E19.2 — answer references |
| REQ-19.3 | 5, 6 | E19.3 — approved export and save |
| REQ-19.4 | 5, 6 | E19.4 — missing evidence warning |
| REQ-20.1 | 5, 6 | E20.1 — specific outreach brief |
| REQ-20.2 | 5, 6 | E20.2 — discovery questions and proof |
| REQ-20.3 | 5, 6 | E20.3 — contextual follow-up |
| REQ-20.4 | 5, 6 | E20.4 — proposal uses confirmed rates |
| REQ-21.1 | 5, 6 | E21.1 — project plan and questions |
| REQ-21.2 | 5, 6 | E21.2 — estimate assumptions |
| REQ-21.3 | 5, 6 | E21.3 — unknown price input |
| REQ-21.4 | 5, 6 | E21.4 — commitment review |
| REQ-22.1 | 4, 5 | I22.1 — approved folder upload |
| REQ-22.2 | 4, 5 | I22.2 — persist Box version |
| REQ-22.3 | 4, 5 | I22.3 — retrieve later version |
| REQ-22.4 | 4, 5 | I22.4 — reconcile uncertain upload |
| REQ-22.5 | 4, 5 | I22.5 — preserve original file |
| REQ-23.1 | 5, 7 | I23.1 — approval before action |
| REQ-23.2 | 5, 7 | I23.2 — show exact destination payload |
| REQ-23.3 | 5, 7 | I23.3 — changed payload invalidates approval |
| REQ-23.4 | 5, 7 | I23.4 — confirmed action audit |
| REQ-23.5 | 5, 7 | I23.5 — separate alert consent |
| REQ-24.1 | 4, 5 | I24.1 — career stage graph |
| REQ-24.2 | 4, 5 | I24.2 — client stage graph |
| REQ-24.3 | 4, 5 | I24.3 — project stage graph |
| REQ-24.4 | 4, 5 | I24.4 — unconfirmed transition denied |
| REQ-24.5 | 4, 5 | I24.5 — stage activity recorded |
| REQ-25.1 | 5, 6 | I25.1 — timestamped activities |
| REQ-25.2 | 5, 6 | I25.2 — persist notes and followups |
| REQ-25.3 | 5, 6 | I25.3 — contextual reminder timing |
| REQ-25.4 | 5, 6 | I25.4 — do not contact suppression |
| REQ-25.5 | 5, 6 | I25.5 — distinguish followup states |
| REQ-26.1 | 5, 7 | I26.1 — natural language plan |
| REQ-26.2 | 5, 7 | I26.2 — tool schema and permission |
| REQ-26.3 | 5, 7 | I26.3 — redacted tool audit |
| REQ-26.4 | 5, 7 | I26.4 — run budget checkpoint |
| REQ-26.5 | 5, 7 | I26.5 — activity inspection |
| REQ-26.6 | 5, 7 | I26.6 — injected instructions ignored |
| REQ-27.1 | 5, 8 | I27.1 — persist recurring schedule |
| REQ-27.2 | 5, 8 | I27.2 — scheduled command execution |
| REQ-27.3 | 5, 8 | I27.3 — step checkpoint |
| REQ-27.4 | 5, 8 | I27.4 — restart without repeated effects |
| REQ-27.5 | 5, 8 | I27.5 — independent source failure |
| REQ-27.6 | 5, 8 | I27.6 — schedule reconciliation |
| REQ-28.1 | 5, 7 | E28.1 — optional track email onboarding |
| REQ-28.2 | 5, 7 | E28.2 — verification link sent |
| REQ-28.3 | 5, 7 | E28.3 — expired or reused token denied |
| REQ-28.4 | 5, 7 | E28.4 — consent after verification |
| REQ-28.5 | 5, 7 | E28.5 — persist alert preferences |
| REQ-28.6 | 5, 7 | E28.6 — new address verification |
| REQ-29.1 | 5 | I29.1 — evaluate current consent and fit |
| REQ-29.2 | 5 | I29.2 — exclude disqualified result |
| REQ-29.3 | 5 | I29.3 — deduplicate across tracks |
| REQ-29.4 | 5 | I29.4 — immediate alert |
| REQ-29.5 | 5 | I29.5 — digest selection |
| REQ-29.6 | 5 | I29.6 — alert content links |
| REQ-29.7 | 5 | I29.7 — potential prospect label |
| REQ-30.1 | 5, 7, 8 | I30.1 — Resend sending policy |
| REQ-30.2 | 5, 7, 8 | I30.2 — persist outbox intent |
| REQ-30.3 | 5, 7, 8 | I30.3 — retry identical idempotency key |
| REQ-30.4 | 5, 7, 8 | I30.4 — expired window reconciliation |
| REQ-30.5 | 5, 7, 8 | I30.5 — verified event update |
| REQ-30.6 | 5, 7, 8 | I30.6 — invalid signature rejected |
| REQ-30.7 | 5, 7, 8 | I30.7 — bounce suppression |
| REQ-30.8 | 5, 7, 8 | I30.8 — bounded retry failure |
| REQ-30.9 | 5, 7, 8 | I30.9 — delivery state distinctions |
| REQ-31.1 | 5, 7 | E31.1 — cancel pending disabled alerts |
| REQ-31.2 | 5, 7 | E31.2 — public unsubscribe |
| REQ-31.3 | 5, 7 | E31.3 — opaque token URL |
| REQ-31.4 | 5, 7 | E31.4 — Radar after opt out |
| REQ-31.5 | 5, 7 | E31.5 — verification separate consent |
| REQ-31.6 | 5, 7 | E31.6 — explicit bounded test email |
| REQ-32.1 | 6 | E32.1 — overview current data |
| REQ-32.2 | 6 | E32.2 — confirmed outcome metrics |
| REQ-32.3 | 6 | E32.3 — empty metrics state |
| REQ-32.4 | 6 | E32.4 — navigation destinations |
| REQ-32.5 | 6 | E32.5 — agent panel context |
| REQ-33.1 | 5, 6 | I33.1 — recurring skill demand |
| REQ-33.2 | 5, 6 | I33.2 — evidence gap suggestions |
| REQ-33.3 | 5, 6 | I33.3 — confirmed source yield |
| REQ-33.4 | 5, 6 | I33.4 — insufficient sample state |
| REQ-33.5 | 5, 6 | I33.5 — exclude draft outcomes |
| REQ-34.1 | 7 | I34.1 — secret redaction |
| REQ-34.2 | 7 | I34.2 — temporary cleanup |
| REQ-34.3 | 7 | I34.3 — owner export |
| REQ-34.4 | 7 | I34.4 — removed index excluded |
| REQ-34.5 | 7 | I34.5 — public contact sources only |
| REQ-34.6 | 7 | I34.6 — private URL rejection |
| REQ-35.1 | 6, 7 | E35.1 — keyboard focus navigation |
| REQ-35.2 | 6, 7 | E35.2 — accessible status labels |
| REQ-35.3 | 6, 7 | E35.3 — long operation progress |
| REQ-35.4 | 6, 7 | E35.4 — recoverable failure UI |
| REQ-35.5 | 6, 7 | E35.5 — responsive contrast checks |
| REQ-36.1 | 2, 5, 8 | I36.1 — durable Sprite configuration |
| REQ-36.2 | 2, 5, 8 | I36.2 — registered HTTP service |
| REQ-36.3 | 2, 5, 8 | I36.3 — restart restores records |
| REQ-36.4 | 2, 5, 8 | I36.4 — redacted operational logs |
| REQ-36.5 | 2, 5, 8 | I36.5 — public service authentication |
| REQ-36.6 | 2, 5, 8 | I36.6 — scheduled run evidence |
| REQ-37.1 | 5, 6 | I37.1 — record connector outcome |
| REQ-37.2 | 5, 6 | I37.2 — show routing reason |
| REQ-37.3 | 5, 6 | I37.3 — distinguish live and test |
| REQ-37.4 | 5, 6 | I37.4 — redacted shareable summary |
| REQ-38.1 | 4, 5 | U38.1 — career dimensions |
| REQ-38.2 | 4, 5 | U38.2 — client dimensions |
| REQ-38.3 | 4, 5 | U38.3 — project dimensions |
| REQ-38.4 | 4, 5 | U38.4 — validated weighted score |
| REQ-38.5 | 4, 5 | U38.5 — unknown dimension treatment |
| REQ-39.1 | 5, 7, 8 | I39.1 — single use token expiry |
| REQ-39.2 | 5, 7, 8 | I39.2 — verification throttle |
| REQ-39.3 | 5, 7, 8 | I39.3 — timezone digest due |
| REQ-39.4 | 5, 7, 8 | I39.4 — dispatch eligibility recheck |
| REQ-39.5 | 5, 7, 8 | I39.5 — empty digest skipped |
| REQ-39.6 | 5, 7, 8 | I39.6 — unchanged result not resent |
| REQ-39.7 | 5, 7, 8 | I39.7 — unsubscribe cancels queue |
| REQ-39.8 | 5, 7, 8 | I39.8 — unsubscribe link and reason |
| REQ-39.9 | 5, 7, 8 | I39.9 — out of order event handling |
| REQ-40.1 | 5, 6 | E40.1 — resume onboarding |
| REQ-40.2 | 5, 6 | E40.2 — pause prevents new work |
| REQ-40.3 | 5, 6 | E40.3 — failed step checkpoint |
| REQ-40.4 | 5, 6 | E40.4 — due followup displayed |
| REQ-40.5 | 5, 6 | E40.5 — confirmed outcome reporting |
| REQ-41.1 | 5, 7 | I41.1 — compare capabilities and costs |
| REQ-41.2 | 5, 7 | I41.2 — eligible fallback or defer |
| REQ-41.3 | 5, 7 | I41.3 — record routing change |
| REQ-41.4 | 5, 7 | I41.4 — deny access bypass |
| REQ-41.5 | 5, 7 | I41.5 — respect retry guidance |
| REQ-41.6 | 5, 7 | I41.6 — exhausted providers manual entry |
| REQ-41.7 | 5, 7 | I41.7 — shared allowance accounting |
| REQ-42.1 | 5, 7 | I42.1 — display capabilities and units |
| REQ-42.2 | 5, 7 | I42.2 — persist routing limits |
| REQ-42.3 | 5, 7 | I42.3 — expired trial disabled |
| REQ-42.4 | 5, 7 | I42.4 — unsupported route state |
| REQ-42.5 | 5, 7 | I42.5 — estimate labelled |
| REQ-42.6 | 5, 7 | I42.6 — disable paid overages |
| REQ-43.1 | 4, 5 | I43.1 — link claim to Box version |
| REQ-43.2 | 4, 5 | I43.2 — show requirement evidence chain |
| REQ-43.3 | 4, 5 | I43.3 — new file version flags drafts |
| REQ-43.4 | 4, 5 | I43.4 — conflict review |
| REQ-43.5 | 4, 5 | I43.5 — rejected fact invalidation |
| REQ-43.6 | 4, 5 | I43.6 — historical evidence versions |
| REQ-44.1 | 4, 5 | E44.1 — propose relevant packet |
| REQ-44.2 | 4, 5 | E44.2 — explain packet and gaps |
| REQ-44.3 | 4, 5 | E44.3 — persist selected items |
| REQ-44.4 | 4, 5 | E44.4 — save approved packet to Box |
| REQ-44.5 | 4, 5 | E44.5 — reassess reused packet |
| REQ-44.6 | 4, 5 | E44.6 — missing proof remains missing |
| REQ-45.1 | 4, 5 | I45.1 — authorized automatic draft save |
| REQ-45.2 | 4, 5 | I45.2 — link Box file and packet |
| REQ-45.3 | 4, 5 | I45.3 — retrieve saved materials |
| REQ-45.4 | 4, 5 | I45.4 — inaccessible Box evidence |
| REQ-45.5 | 4, 5 | I45.5 — redact shared packet |
| REQ-45.6 | 4, 5 | I45.6 — preserve Box sharing |
| REQ-46.1 | 5, 6 | I46.1 — link provider run and source |
| REQ-46.2 | 5, 6 | I46.2 — record selection reason |
| REQ-46.3 | 5, 6 | I46.3 — display claim file versions |
| REQ-46.4 | 5, 6 | I46.4 — compare distinct evidence |
| REQ-46.5 | 5, 6 | I46.5 — redact exported run |
| REQ-47.1 | 5, 7 | I47.1 — Exa targeted query |
| REQ-47.2 | 5, 7 | I47.2 — preserve Exa source excerpts |
| REQ-47.3 | 5, 7 | I47.3 — budget shortlisted contents |
| REQ-47.4 | 5, 7 | I47.4 — reserve setup search |
| REQ-47.5 | 5, 7 | I47.5 — fallback on Exa failure |
| REQ-48.1 | 5, 7 | I48.1 — bounded Google Jobs search |
| REQ-48.2 | 5, 7 | I48.2 — capture job fields |
| REQ-48.3 | 5, 7 | I48.3 — merge overlapping job |
| REQ-48.4 | 5, 7 | I48.4 — enforce pagination quota |
| REQ-48.5 | 5, 7 | I48.5 — redact SerpApi query key |
| REQ-49.1 | 5, 7 | I49.1 — Linkup bounded search |
| REQ-49.2 | 5, 7 | I49.2 — Browserbase source gap |
| REQ-49.3 | 5, 7 | I49.3 — release browser session |
| REQ-49.4 | 5, 7 | I49.4 — Clay public fields |
| REQ-49.5 | 5, 7 | I49.5 — unverified specialist disabled |
| REQ-50.1 | 5, 7 | I50.1 — record free terms |
| REQ-50.2 | 5, 7 | I50.2 — unknown billing blocked |
| REQ-50.3 | 5, 7 | I50.3 — prefer verified free |
| REQ-50.4 | 5, 7 | I50.4 — stop exhausted trial |
| REQ-50.5 | 5, 7 | I50.5 — count setup and retries |
| REQ-50.6 | 5, 7 | I50.6 — distinguish estimated balance |
| REQ-51.1 | 5, 9 | I51.1 — real search readiness gate |
| REQ-51.2 | 5, 9 | I51.2 — budget connector check |
| REQ-51.3 | 5, 9 | I51.3 — show contribution provenance |
| REQ-51.4 | 5, 9 | I51.4 — unverified connector state |

