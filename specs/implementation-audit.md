> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Prospect Radar implementation audit

**Scope** — Repository review against [requirements](requirements.md), [design](design.md) and [original tasks](tasks.md). The working tree was inspected on 28 December 2026. This audit covers source code, local automated checks and an authenticated browser walkthrough. It does not certify a deployed Sprite or live provider accounts.

## Findings

The repository contains a broad set of domain files and tests, but the connected product is largely limited to login and a minimal onboarding save. Most pages render headings or static text. There is no shared workspace shell, stylesheet, component system or motion layer. Several external adapters return synthetic results, and many services have no route or UI caller. The existing task checkbox is preserved as found and is not evidence of completion.

| Priority | Evidence | Impact |
| --- | --- | --- |
| P0 | `src/lib/seed.ts` defaults to `owner` / `secret`; `src/app/layout.tsx` calls it on every render. | Default credentials and a build-time race. The production build failed with a unique username constraint error during prerender. |
| P0 | `src/app/(workspace)/overview/page.tsx` and `agent/page.tsx` expose unguarded stubs at `/overview` and `/agent`. Several `/workspace/*` pages also lack a shared guard. | Authentication and data access are inconsistent. The evidence removal endpoint checks a session but its update is by item ID alone. |
| P0 | `src/lib/safe-http.ts` only blocks two hostnames in its separate validator. `safeFetch` does not call it and reads the whole body before enforcing size. | Private-network and redirect requests are not safely constrained. Add DNS/IP and redirect protections before enabling public retrieval. |
| P0 | `src/app/api/webhooks/resend/route.ts` accepts any body; `src/app/unsubscribe/page.tsx` always claims success. | No signature verification, no real unsubscribe and no reliable delivery state. |
| P1 | `src/integrations/exa/index.ts`, `serpapi/index.ts` and other search adapters synthesize results. `src/integrations/resend/index.ts` fabricates a send ID and `src/modules/documents/box/index.ts` fabricates a file ID. | Discovery, delivery and Box saves cannot be treated as real. |
| P1 | `src/app/api/scans/route.ts` creates an in-memory `JobStore`; `src/jobs/worker.ts` has no persistent queue execution. | A 202 response does not establish a durable scan or a result. |
| P1 | `src/app/workspace/{radar,evidence,pipeline}/page.tsx` contain headings or empty text. `src/app/workspace/onboarding/page.tsx` only saves one summary and one track. | The user cannot complete the main discovery, evidence, preparation or pursuit journeys. |
| P1 | `src/db/client.ts` creates tables with raw startup SQL; `src/db/schema.ts` covers only a subset. Several records lack opportunity or workspace relationships. | Drizzle definitions, ownership and the designed data model diverge. Migrations and safe upgrades need work. |
| P1 | `tests/integration/resend-webhook.test.ts` and `notification-controls.test.ts` contain unconditional assertions. The browser full-journey test visits a page without completing a journey. | Green test names overstate verified behavior. |
| P1 | Root layout has no CSS import, and the inspected Radar screenshot at 1440×900 shows only a heading and an empty-state sentence. | No coherent navigation, hierarchy, visual identity, responsive layout or motion. |
| P2 | `src/modules/analytics/index.ts` labels profile skills as recurring after any confirmed outcome. `src/modules/pipelines/index.ts` uses one shared stage list. | Insights and stage transitions do not implement the specified business rules. |

## Verification performed

- `npm run typecheck` passed.
- `npm test` passed 157 tests in 65 files with the default environment. There are 25 occurrences of `expect(true).toBe(true)` in test files. A separate run with a temporary data directory failed the runtime path assertion because that assertion assumes `/data/`.
- `npm run build` compiled and type-checked, then failed while prerendering `/login` with `SQLITE_CONSTRAINT_UNIQUE` in owner seeding. The build used an isolated temporary data directory.
- `npm run test:e2e -- --workers=2` ran against a fresh local test database. 12 passed and 3 failed. The overview and agent tests target missing `/workspace/overview` and `/workspace/agent` routes. The unsubscribe test has an ambiguous text locator.
- A local Chromium walkthrough verified login, the bare workspace and Radar, and the unguarded `/overview` and `/agent` stubs. No live connector was called.

## Requirement comparison

**Partial** means some code exists, with a material gap in the end-to-end behavior. **Missing** means the required user-facing behavior or external operation was not found. No row is marked complete without a connected path and meaningful checks.

| Requirement | State | Evidence and remaining gap |
| --- | --- | --- |
| REQ-01 Secure workspace | Partial | Session hashing and revocation exist in `modules/auth` and `lib/session`. Default seed, unguarded routes, missing production Secure cookie and CSRF enforcement remain. |
| REQ-02 Professional profile | Partial | `modules/profile` stores facts; onboarding inserts a confirmed summary. Gemini extraction is deterministic and no fact review UI exists. |
| REQ-03 Multi-track preferences | Partial | `modules/tracks` persists one type per call. The form lacks independent track settings, confirmation and pause controls. |
| REQ-04 Box consent | Partial | Local consent and folder checks exist. No live folder browser, creation, ancestry verification or reconnect flow. |
| REQ-05 Evidence ingestion | Partial | Parsers exist for several formats. No Box download/index job; OCR returns an unavailable error and The PDF parser calls a v1-style function while the installed v2 README describes the PDFParse class. Verify with a real PDF fixture. |
| REQ-06 Evidence library | Partial | SQL search and removal helpers exist. The page is empty, and removal lacks ownership checks. No linked opportunities or Box management links. |
| REQ-07 Connector health | Partial | `connector-health.ts` classifies supplied flags. Gateway discovery reads custom env variables and no real health screen or permission probe is wired. |
| REQ-08 Search planning | Partial | `discovery/planner.ts` falls back to “software engineer” and ignores confirmed facts and active status. Scan enqueue does not execute the plan. |
| REQ-09 Creative source workflows | Partial | `sources/index.ts` uses keywords to label signals. No original-page retrieval, mapping, public-contact verification or source lineage. |
| REQ-10 Credit controls | Partial | `integrations/usage` sums units across all time. No atomic reservations, periods, reconciliation, cache or unknown-outcome handling. |
| REQ-11 Source freshness | Missing | Opportunity rows have source and creation time only. No publication, verification, primary evidence or availability history. |
| REQ-12 Deduplication | Missing | `upsertOpportunity` always inserts a new UUID. No canonical identity, merge or source observations. |
| REQ-13 Qualification | Partial | Weighted averaging exists. No validated weights, eligibility gates, classification, priority or persisted corrections. |
| REQ-14 Career | Missing | Board normalization and a planner exist, but no real search, role assessment or usable Career view. |
| REQ-15 Client Acquisition | Missing | No ideal customer editor, sourced contact route, signal-to-service assessment or client detail view. |
| REQ-16 Project Discovery | Missing | Proposal helper joins strings. No published deadlines, requirements, budget labels or availability checks. |
| REQ-17 Radar | Missing | Radar page always says no opportunities. No filtering, details, decisions or scan progress. |
| REQ-18 Document integrity | Partial | Revisions and packets have separate helpers. Claim references, review transitions and ownership are missing. |
| REQ-19 Career preparation | Missing | `preparation/career` joins facts into a body. No grounded resume, cover letter, answers or export UI. |
| REQ-20 Client preparation | Missing | `preparation/client` constructs generic text. No sourced brief, meeting questions or follow-up workflow. |
| REQ-21 Project preparation | Missing | `preparation/project` joins deliverables and labels a rate. No assumptions, milestones or review of commitments. |
| REQ-22 Box persistence | Missing | `uploadToBox` returns a synthetic ID. No upload, retrieval or reconciliation. |
| REQ-23 Approvals | Partial | Payload hashing exists in memory. No persisted decision, destination validation, review screen or confirmed external action. |
| REQ-24 Pipelines | Partial | `pipelines/index.ts` inserts a generic stage with no opportunity link; confirmation is supplied by the caller. Track-specific transitions and timeline are missing. |
| REQ-25 Follow-ups | Partial | Follow-up IDs equal contact text and lack opportunity links. No reminder worker, interaction-aware timing or usable UI. |
| REQ-26 Agent control | Partial | Tool specs and checkpoints exist. Validation treats schema keys as inputs, planner matches keywords, and no executing tool registry is wired. |
| REQ-27 Scheduling | Partial | A cron string can be stored. The worker uses a Map, lease expiry logic does not use per-job expiry, and no Fly Automation reconciliation exists. |
| REQ-28 Email onboarding | Partial | Token hashing exists. No address verification route, consent settings, real sending or onboarding UI. |
| REQ-29 Relevant alerts | Partial | A boolean eligibility helper exists. No current preference lookup, deduplication or discovery-to-outbox integration. |
| REQ-30 Resend delivery | Missing | Sending and webhook paths simulate success. No signature checks, provider idempotency, bounce suppression or retry lifecycle. |
| REQ-31 Notification controls | Missing | Unsubscribe is a static success page. No revocable tokens, preference controls or authorized test sends. |
| REQ-32 Overview/navigation | Missing | Overview is static text and navigation is absent. The browser test targets a nonexistent canonical route. |
| REQ-33 Growth insights | Partial | Analytics groups supplied rows but does not query observed opportunities or distinguish actual outcome types. No report UI. |
| REQ-34 Privacy/lifecycle | Partial | Key-based redaction and URL checks are incomplete. No robust SSRF protection, scoped deletion, export or temporary-file lifecycle. |
| REQ-35 Accessibility | Missing | No responsive styling, focus system or motion preferences. Existing browser accessibility test checks login labels only. |
| REQ-36 Fly runtime | Partial | `fly/runtime.ts` validates a configuration object. No verified service registration or persistent worker entry point; live Sprite state unverified. |
| REQ-37 Connector evidence | Partial | Activity rows store some metadata. No run-linked contribution record, selection explanation or shareable export UI. |
| REQ-38 Qualification dimensions | Partial | A generic weighted function exists. No track dimension definitions, explanations or validated user weights. |
| REQ-39 Notification lifecycle | Partial | Basic token and outbox tables exist. No atomic consume, digest time zones, dispatch recheck or event ordering. |
| REQ-40 Workspace operation | Partial | Persistence helpers exist. No resumable onboarding, effective run pause, linked due reminders or reporting updates. |
| REQ-41 Routing/failover | Partial | Router sorts by remaining allowance. It lacks operation cost, source policy, cache and denial-aware retry rules. |
| REQ-42 Capability/budget visibility | Partial | No settings UI or persistent provider configuration and eligibility evidence. |
| REQ-43 Box lineage | Partial | `traceClaims` checks strings and `flagChangedFiles` uses substring matching. No relational version or impact tracking. |
| REQ-44 Evidence packets | Partial | `buildPacket` returns all input facts, including gaps. No relevance selection, editable references or saved packet documents. |
| REQ-45 Box continuity | Missing | No actual uploads, version retrieval or preserved approval state. |
| REQ-46 Demonstrable contributions | Partial | Activity helpers lack opportunity-to-operation lineage and safe shareable summaries. |
| REQ-47 Exa | Missing | Adapter returns `exa.example` URLs and synthetic content. No gateway requests. |
| REQ-48 SerpApi | Missing | Adapter returns `jobs.example` URLs. No Google Jobs request, pagination or credential redaction. |
| REQ-49 Specialist providers | Missing | Linkup, Browserbase and Clay factories return synthetic data. Session release and public-field restrictions are absent. |
| REQ-50 Free-tier eligibility | Partial | A numeric counter exists. No plan expiry, shared periods, account policy or billable setup tracking. |
| REQ-51 Connector validation | Partial | Validation accepts a caller-provided boolean. No authorized operation or recorded usage establishes readiness. |

## Design comparison

| Design section | Observed implementation | Required correction |
| --- | --- | --- |
| 2 Architecture | Next routes and SQLite helpers exist. The scan route creates an in-memory store and no worker consumes it. | Connect durable jobs, domain services and provider operations through the same execution path. |
| 3 Components | Most modules exist as small helpers. There is no `src/components` directory. | Replace synthetic adapters and compose services into real routes and interactive screens. |
| 4 Data model | `db/client.ts` creates more tables than `db/schema.ts` describes. Pipelines and activities lack the designed opportunity relationships. | Migrate existing data safely, add missing relations and indexes, and scope queries by workspace. |
| 5 Interfaces | The API exposes login, logout, onboarding, evidence search/removal, scans and a webhook. Most proposed interfaces are absent. | Implement the specified validation, authorization, conflict and error responses as each slice needs them. |
| 6 User experience | There is no shared layout, navigation or stylesheet. The root page is a text label. | Apply the proposed visual direction to each connected workflow, including empty and error states. |
| 7 Security | Session tokens are hashed. Login uses a process-local throttle and the username as its throttle key. The cookie lacks an explicit production Secure flag. CSRF helpers are not enforced by the routes. | Harden provisioning, session boundaries, request validation and public fetches before enabling integrations. |
| 8 Recovery | Checkpoint helpers and a lease table exist, but scans use a Map. | Add transactional claims, durable checkpoints, retry limits and reconciliation for uncertain external writes. |
| 9 Vertical slices | Tests exercise isolated helpers, and some browser tests only assert a heading or URL. | Require an authenticated, persisted journey and meaningful error tests for every slice. |
| 11 Coverage | Test names resemble acceptance IDs. Several assertions are unconditional or test a different behavior. | Trace criteria to actual assertions and keep live connector evidence separate from fixtures. |

## Connector gaps

Box, Resend, Gemini, Exa and SerpApi have no real provider call in the inspected code. Firecrawl, Tavily, Geonode, Hyperbrowser, Parallel, Linkup, Browserbase and Clay return synthetic objects. Public job-board code normalizes supplied JSON but does not fetch a board. Fly runtime validation does not establish a running service or automation.

The completion plan requires supported Fly gateway operations first. Verify the installed gateway's actual capabilities and account allowances before enabling a provider. Optional connectors remain disabled when unavailable or free-only eligibility is unverified. Never mark a fabricated response as a live contribution. Use isolated test doubles only in tests.

## Next plan

[Completion tasks](completion-tasks.md) organize the gaps into end-to-end slices. [UI and motion direction](ui-ux-direction.md) defines the proposed visual system and measurable interaction checks. Keep the original requirements and task history intact. The new plan supersedes completion assumptions while preserving the original scope.
