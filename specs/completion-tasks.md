> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Prospect Radar completion tasks

**Status** — Draft completion plan, 28 December 2026. All tasks await execution.  
**Inputs** — [Implementation audit](implementation-audit.md), [UI and motion direction](ui-ux-direction.md), [requirements](requirements.md) and [design](design.md).

**Detailed instructions** — [Task-by-task implementation guides](completion-guides/README.md), [visual implementation](completion-guides/10-visual-implementation.md) and [contract examples](completion-guides/11-contract-examples.md).

## Execution rules

Complete one vertical slice at a time. Each slice must connect the UI, service, persistence, authorized integrations and automated checks before advancing. Reuse working code where practical. Preserve existing user data and original task history. Paths below are proposed changes to the current repository.

Read the installed Next.js guides under `node_modules/next/dist/docs/` before writing code, as required by [AGENTS.md](../AGENTS.md). Keep the managed Next.js instructions intact. Use Fly Sprites connector routes for supported external operations. Local code editing, SQLite and test execution remain in the development environment. Use public board APIs only where no suitable connector exists. Keep optional providers disabled until free-only eligibility and supported operations are verified. No paid fallback or access-denial bypass.

Tests use isolated fixtures for deterministic failures and screenshots. A fixture is never proof of a live connector. Run a bounded real connector check only with authorization and verified free allowance, and mark untested integrations unverified. No production feature may return synthetic provider results. Apply the [UI direction](ui-ux-direction.md) throughout each slice, including focus, reduced motion, responsive behavior and real loading/error states.

The installed pdf-parse README documents the v2 PDFParse class. The current parser calls the imported module as a function, so verify extraction against a real PDF fixture.

Open the corresponding slice guide for ordered implementation steps, concrete pass conditions and test commands. Each task names its primary automated check. Expand the named scenarios to cover the referenced requirement groups and the relevant design section 11 criteria. Run earlier slice regressions before advancing. Mark tasks complete only after the behavior and checks pass.

## Ordered vertical slices

- [x] 1. Secure workspace and polished onboarding
  - [x] 1.1 Remove unsafe startup seeding

    **Guide** — [Open task 1.1](completion-guides/01-workspace.md#task-1-1).

    **Code** — `src/app/layout.tsx`, `src/lib/seed.ts`, `src/lib/config.ts`. Move owner provisioning to an explicit server-only setup command. Reject default production credentials and make initialization atomic.  
    **Verify** — `tests/integration/auth.test.ts`. Test concurrent provisioning, invalid configuration and no credentials during build.  
    **Requirements** — REQ-01, REQ-36.

  - [x] 1.2 Repair database foundation

    **Guide** — [Open task 1.2](completion-guides/01-workspace.md#task-1-2).

    **Code** — `src/db/client.ts`, `src/db/schema.ts`, `src/db/migrations`. Align typed schema and migrations with the design. Add foreign keys, workspace indexes and transactional upgrades.  
    **Verify** — `tests/integration/storage.test.ts`. Test fresh and upgraded databases, rollback and restart persistence.  
    **Requirements** — REQ-01, REQ-02, REQ-03, REQ-34, REQ-36.

  - [x] 1.3 Resolve the real Fly connector gateway

    **Guide** — [Open task 1.3](completion-guides/01-workspace.md#task-1-3).

    **Code** — `src/integrations/gateway`, `src/integrations/validation`. Replace assumed environment-only discovery with the authorized Sprite connector discovery mechanism. Allowlist supported operations and keep gateway credentials server-side.  
    **Verify** — `tests/integration/gateway.test.ts`. Test missing, restricted and malformed discovery responses, route allowlists and credential redaction.  
    **Requirements** — REQ-07, REQ-42, REQ-51.

  - [x] 1.4 Configure the durable Fly runtime

    **Guide** — [Open task 1.4](completion-guides/01-workspace.md#task-1-4).

    **Code** — `src/integrations/fly`, `src/jobs`, `src/lib/config.ts`. Implement validated web and private worker service configuration for a named Sprite and durable data path. Avoid starting services or provisioning accounts during build.  
    **Verify** — `tests/integration/fly-runtime.test.ts`. Test service configuration, private worker boundaries and durable-path validation.  
    **Requirements** — REQ-36.

  - [x] 1.5 Enforce authenticated boundaries

    **Guide** — [Open task 1.5](completion-guides/01-workspace.md#task-1-5).

    **Code** — `src/lib/session.ts`, `src/modules/auth`, `src/lib/authorization.ts`, `src/app/api/auth`. Centralize session and ownership checks, production cookie flags, CSRF and origin checks, durable throttling and safe errors.  
    **Verify** — `tests/integration/auth.test.ts`. Test anonymous, cross-workspace, expired, revoked, forged and throttled requests.  
    **Requirements** — REQ-01, REQ-34.

  - [x] 1.6 Unify workspace routes

    **Guide** — [Open task 1.6](completion-guides/01-workspace.md#task-1-6).

    **Code** — `src/app/(workspace)`, `src/app/workspace`, `src/app/(auth)`. Choose canonical /workspace routes, guard every page and redirect legacy stubs. Make logout revoke the session and redirect.  
    **Verify** — `tests/e2e/auth.spec.ts`. Test direct URLs, redirects, sign-in and sign-out without exposing data.  
    **Requirements** — REQ-01, REQ-32, REQ-40.

  - [x] 1.7 Build the visual system in the secure shell

    **Guide** — [Open task 1.7](completion-guides/01-workspace.md#task-1-7).

    **Code** — `src/app/globals.css`, `src/app/layout.tsx`, `src/components/shell`, `src/components/ui`. Import design tokens, typography, responsive navigation, accessible controls and reduced-motion defaults from the UI direction. Connect navigation as slices land.  
    **Verify** — `tests/e2e/shell.spec.ts`. Check keyboard focus, active navigation and desktop, tablet and mobile layouts.  
    **Requirements** — REQ-32, REQ-35.

  - [x] 1.8 Create real profile review

    **Guide** — [Open task 1.8](completion-guides/01-workspace.md#task-1-8).

    **Code** — `src/modules/profile`, `src/integrations/gemini`, `src/app/api/onboarding`. Validate model consent and structured output through the supported Fly gateway. Persist proposed, edited and rejected facts with provenance. Offer manual entry on failure.  
    **Verify** — `tests/integration/profile.test.ts`. Test consent denial, invalid model output, manual entry and rejected claim exclusion.  
    **Requirements** — REQ-02, REQ-07.

  - [x] 1.9 Connect independent track preferences

    **Guide** — [Open task 1.9](completion-guides/01-workspace.md#task-1-9).

    **Code** — `src/modules/tracks`, `src/app/api/onboarding`, `src/components/onboarding`. Persist and validate separate Career, Client Acquisition and Project settings, weights and confirmation. Pause tracks without losing settings.  
    **Verify** — `tests/integration/tracks.test.ts`. Test multiple tracks, invalid preferences, pause and future assessment changes.  
    **Requirements** — REQ-03, REQ-38.

  - [x] 1.10 Finish resumable onboarding

    **Guide** — [Open task 1.10](completion-guides/01-workspace.md#task-1-10).

    **Code** — `src/app/workspace/onboarding`, `src/components/onboarding`, `src/modules/profile`. Connect step progress, editable facts and independent track cards to saved state. Offer optional Box and email setup when available.  
    **Verify** — `tests/e2e/onboarding.spec.ts`. Test interruption, reload, validation and multiple selections with keyboard navigation.  
    **Requirements** — REQ-02, REQ-03, REQ-35, REQ-40.

  - [x] 1.11 Add purposeful onboarding motion

    **Guide** — [Open task 1.11](completion-guides/01-workspace.md#task-1-11).

    **Code** — `src/components/ui`, `src/components/onboarding`, `src/app/globals.css`. Animate step changes and control feedback using the proposed timings. Preserve focus and disable movement under reduced motion.  
    **Verify** — `tests/e2e/onboarding-motion.spec.ts`. Check focus, no motion in reduced mode and no layout overflow at 390 px.  
    **Requirements** — REQ-35.

- [x] 2. Box evidence and searchable proof

  **Gate record** — Automated verification passed for Box policy, parsers, OCR, evidence indexing, lineage, search pagination, Box setup and evidence review. A live Box check was not possible in this environment because no Box connector/gateway was available; HTTP doubles and browser flows do not establish live Box readiness.

  - [x] 2.1 Connect authorized Box operations

    **Guide** — [Open task 2.1](completion-guides/02-box.md#task-2-1).

    **Code** — `src/integrations/gateway`, `src/integrations/box`, `src/modules/box`. Resolve approved Fly routes server-side, validate responses and enforce verified folder ancestry and explicit file selection. Record actual connection states.  
    **Verify** — `tests/integration/box-policy.test.ts`. Test denied ancestry, revoked access and malformed provider responses.  
    **Requirements** — REQ-04, REQ-07.

  - [x] 2.2 Build Box setup in the workspace

    **Guide** — [Open task 2.2](completion-guides/02-box.md#task-2-2).

    **Code** — `src/app/workspace/evidence`, `src/components/box`, `src/app/api/box`. Show grant scope, browse permitted folders, save consent and create approved folders through the connector. Offer reconnect on expiry.  
    **Verify** — `tests/e2e/box-setup.spec.ts`. Test consent, folder selection, creation failure and reconnect without widening scope.  
    **Requirements** — REQ-04, REQ-35.

  - [x] 2.3 Index selected files durably

    **Guide** — [Open task 2.3](completion-guides/02-box.md#task-2-3).

    **Code** — `src/modules/evidence`, `src/jobs`, `src/integrations/box`, `src/db`. Download selected versions, queue bounded extraction and store file/version/location provenance. Keep originals unchanged and continue after per-file errors.  
    **Verify** — `tests/integration/evidence-index.test.ts`. Test multiple files, duplicate versions, inaccessible files and confirmed facts on reindex.  
    **Requirements** — REQ-05, REQ-43.

  - [x] 2.4 Implement bounded format parsing and OCR

    **Guide** — [Open task 2.4](completion-guides/02-box.md#task-2-4).

    **Code** — `src/modules/evidence/parsers`, `src/modules/evidence/ocr.ts`. Verify the installed PDF parser API, support all six formats with resource limits. Run bounded OCR for image-only PDFs and clean temporary files.  
    **Verify** — `tests/integration/ocr.test.ts`. Use real format fixtures, image-only PDFs, oversized archives and failed OCR cleanup.  
    **Requirements** — REQ-05, REQ-34.

  - [x] 2.5 Connect evidence review and search

    **Guide** — [Open task 2.5](completion-guides/02-box.md#task-2-5).

    **Code** — `src/modules/evidence`, `src/app/api/evidence`, `src/components/evidence`. Scope search and removal to the owner. Connect fact confirmation, rejection, source links, indexing progress and recoverable errors.  
    **Verify** — `tests/e2e/evidence.spec.ts`. Test search, review, removal and denial of another workspace's item ID.  
    **Requirements** — REQ-02, REQ-06, REQ-35.

  - [x] 2.6 Preserve evidence lineage

    **Guide** — [Open task 2.6](completion-guides/02-box.md#task-2-6).

    **Code** — `src/modules/evidence/lineage`, `src/db`. Link facts to immutable file versions and record conflicts and deselections. Mark affected matches and drafts for review when present.  
    **Verify** — `tests/integration/lineage.test.ts`. Test changed versions, rejected facts and conflict resolution without overwriting confirmed history.  
    **Requirements** — REQ-43, REQ-45.

- [x] 3. Real discovery and Radar for Career
  - [x] 3.1 Protect public retrieval

    **Guide** — [Open task 3.1](completion-guides/03-discovery.md#task-3-1).

    **Code** — `src/lib/safe-http.ts`, `src/modules/sources`. Validate schemes, DNS and IP destinations on every redirect and connection. Bound streaming bytes and time, block private networks and honor source restrictions.  
    **Verify** — `tests/unit/safe-http.test.ts`. Test IPv4, IPv6, DNS rebinding, redirect targets, oversized streams and timeouts.  
    **Requirements** — REQ-08, REQ-34.

  - [x] 3.2 Implement free-first budgets

    **Guide** — [Open task 3.2](completion-guides/03-discovery.md#task-3-2).

    **Code** — `src/integrations/usage`, `src/modules/discovery/settings.ts`, `src/db`. Persist provider eligibility, billing units, expiry and monthly/run limits. Reserve atomically, reconcile actual usage and pause unknown costly outcomes.  
    **Verify** — `tests/integration/usage.test.ts`. Test concurrent reservations, shared limits, expired trials and uncertain requests.  
    **Requirements** — REQ-10, REQ-42, REQ-50.

  - [x] 3.3 Connect provider settings

    **Guide** — [Open task 3.3](completion-guides/03-discovery.md#task-3-3).

    **Code** — `src/app/workspace/settings`, `src/components/settings`, `src/app/api/connectors`. Show actual capability and readiness, allowance or unknown, priority and disabled reasons. Require verified free-only eligibility before unattended work.  
    **Verify** — `tests/e2e/provider-settings.spec.ts`. Test settings persistence, unsupported operations and no-spend defaults.  
    **Requirements** — REQ-07, REQ-42, REQ-50.

  - [x] 3.4 Replace synthetic search adapters

    **Guide** — [Open task 3.4](completion-guides/03-discovery.md#task-3-4).

    **Code** — `src/integrations/exa`, `src/integrations/serpapi`, `src/integrations/job-boards`. Use supported Fly routes for Exa search/contents and SerpApi Google Jobs. Fetch permitted structured boards where no connector exists. Redact credentials and retain source links.  
    **Verify** — `tests/integration/search-providers.test.ts`. Test gateway contracts, pagination budgets, source mapping and failures with isolated doubles. Gate real checks on authorized free allowance.  
    **Requirements** — REQ-14, REQ-47, REQ-48, REQ-51.

  - [x] 3.5 Plan and execute a real scan

    **Guide** — [Open task 3.5](completion-guides/03-discovery.md#task-3-5).

    **Code** — `src/modules/discovery`, `src/jobs/worker.ts`, `src/app/api/scans`, `src/db`. Build queries from confirmed facts and active preferences. Persist jobs and expiring leases, execute the chosen source and checkpoint results.  
    **Verify** — `tests/integration/scan-worker.test.ts`. Test restart, empty results, failure and workspace isolation with SQLite.  
    **Requirements** — REQ-08, REQ-27, REQ-40.

  - [x] 3.6 Normalize and verify results

    **Guide** — [Open task 3.6](completion-guides/03-discovery.md#task-3-6).

    **Code** — `src/modules/opportunities`, `src/modules/sources`, `src/db`. Store canonical identities, source observations, dates and availability. Merge duplicates while preserving notes and evidence; mark unknown freshness.  
    **Verify** — `tests/integration/normalize.test.ts`. Test duplicate URLs and IDs, uncertain matches, closed listings and failed verification.  
    **Requirements** — REQ-11, REQ-12.

  - [x] 3.7 Assess Career results

    **Guide** — [Open task 3.7](completion-guides/03-discovery.md#task-3-7).

    **Code** — `src/modules/qualification`, `src/modules/opportunities`. Separate mandatory eligibility from weighted fit. Persist 0–100 explanations, unknown dimensions, priorities and source-backed compensation and application links.  
    **Verify** — `tests/unit/qualification.test.ts`. Test mandatory failure, missing evidence, invalid weights and role preferences.  
    **Requirements** — REQ-13, REQ-14, REQ-38.

  - [x] 3.8 Connect the visual Radar

    **Guide** — [Open task 3.8](completion-guides/03-discovery.md#task-3-8).

    **Code** — `src/app/workspace/radar`, `src/components/radar`, `src/app/api/opportunities`. Render real results, filters, detail, save and dismiss actions, progress and empty states. Add a scan visualization driven by persisted events and a text equivalent.  
    **Verify** — `tests/e2e/career-radar.spec.ts`. Run a scan against isolated provider fixtures, open source evidence and persist a decision. Check reduced motion.  
    **Requirements** — REQ-17, REQ-35.

  - [x] 3.9 Connect Overview to current data

    **Guide** — [Open task 3.9](completion-guides/03-discovery.md#task-3-9).

    **Code** — `src/app/workspace/overview`, `src/components/overview`. Show active tracks, actual results, priorities and scan action. Display honest empty states and add later metrics when their slices supply data.  
    **Verify** — `tests/e2e/overview.spec.ts`. Check empty and populated workspaces and navigation to a result.  
    **Requirements** — REQ-32, REQ-35.

- [x] 4. Client and Project discovery with provider failover
  - [x] 4.1 Implement policy-aware routing

    **Guide** — [Open task 4.1](completion-guides/04-multi-track.md#task-4-1).

    **Code** — `src/modules/discovery/router`, `src/integrations/policies`, `src/db`. Select by operation, source policy, cache, cost and remaining allowance. Respect retry guidance and forbid switching providers to bypass access denial.  
    **Verify** — `tests/integration/routing.test.ts`. Test rate limits, exhausted budgets, cached results and forbidden-source failover.  
    **Requirements** — REQ-08, REQ-41.

  - [x] 4.2 Connect complementary providers

    **Guide** — [Open task 4.2](completion-guides/04-multi-track.md#task-4-2).

    **Code** — `src/integrations/firecrawl`, `src/integrations/tavily`, `src/integrations/geonode`, `src/integrations/hyperbrowser`. Implement supported search, extraction and mapping operations through Fly. Bound requests and record actual source evidence and usage.  
    **Verify** — `tests/integration/search-extract.test.ts`. Verify each operation contract and denial behavior with isolated provider responses.  
    **Requirements** — REQ-08, REQ-09, REQ-41, REQ-51.

  - [x] 4.3 Connect optional specialists

    **Guide** — [Open task 4.3](completion-guides/04-multi-track.md#task-4-3).

    **Code** — `src/integrations/linkup`, `src/integrations/browserbase`, `src/integrations/clay`, `src/integrations/parallel`. Implement permitted routes only. Release browser sessions, limit Clay to public business fields and keep unverified paid routes disabled.  
    **Verify** — `tests/integration/optional-connectors.test.ts`. Test session cleanup on errors, public-field filtering, free eligibility and bounded Parallel search/extract.  
    **Requirements** — REQ-49, REQ-50, REQ-51.

  - [x] 4.4 Gate live connector readiness

    **Guide** — [Open task 4.4](completion-guides/04-multi-track.md#task-4-4).

    **Code** — `src/integrations/validation`, `src/integrations/usage`, `src/app/api/connectors`. Reserve free allowance before a permitted setup probe, record the real operation and usage, and keep unexercised connectors unverified.  
    **Verify** — `tests/integration/connector-validation.test.ts`. Test no-budget and failed probes using doubles. Run a bounded real search only with authorized free allowance.  
    **Requirements** — REQ-10, REQ-42, REQ-50, REQ-51.

  - [x] 4.5 Investigate business signals

    **Guide** — [Open task 4.5](completion-guides/04-multi-track.md#task-4-5).

    **Code** — `src/modules/sources`, `src/modules/discovery`, `src/modules/opportunities`. Retrieve original announcements and relevant public service or procurement pages. Record verified public contacts and label inferred needs as potential fit.  
    **Verify** — `tests/integration/business-signals.test.ts`. Distinguish published requests, hypotheses and unknown contacts with source provenance.  
    **Requirements** — REQ-09, REQ-15.

  - [x] 4.6 Discover published projects

    **Guide** — [Open task 4.6](completion-guides/04-multi-track.md#task-4-6).

    **Code** — `src/modules/discovery`, `src/modules/qualification`, `src/modules/opportunities`. Extract deliverables, eligibility, deadline and submission rules. Label budgets as published, estimated or unknown and close expired bids.  
    **Verify** — `tests/integration/project-discovery.test.ts`. Test deadline boundaries, missing budget, capacity gaps and eligibility.  
    **Requirements** — REQ-16, REQ-38.

  - [x] 4.7 Connect track-specific scoring

    **Guide** — [Open task 4.7](completion-guides/04-multi-track.md#task-4-7).

    **Code** — `src/modules/qualification`, `src/app/api/opportunities`. Validate weights and corrections for each track. Persist classification, mandatory gates and dimension contributions with explicit unknowns.  
    **Verify** — `tests/integration/qualification.test.ts`. Test all three tracks, disqualification, recalculation and unsupported dimensions.  
    **Requirements** — REQ-13, REQ-38.

  - [x] 4.8 Connect track views and filters

    **Guide** — [Open task 4.8](completion-guides/04-multi-track.md#task-4-8).

    **Code** — `src/app/workspace`, `src/components/radar`. Add Career, Client Acquisition and Projects views with track-specific details and filters for dates, score, source, location, compensation and stage.  
    **Verify** — `tests/e2e/multi-track.spec.ts`. Test cross-track results, filters, source links and distinct mobile detail views.  
    **Requirements** — REQ-14, REQ-15, REQ-16, REQ-17, REQ-35.

  - [x] 4.9 Expose contribution evidence

    **Guide** — [Open task 4.9](completion-guides/04-multi-track.md#task-4-9).

    **Code** — `src/modules/discovery`, `src/components/agent`, `src/db`. Persist routing reasons, operation, usage and artifact references per run and result. Distinguish verified live operations from test fixtures.  
    **Verify** — `tests/integration/contributions.test.ts`. Test two eligible providers, failover and provenance in the run view.  
    **Requirements** — REQ-37, REQ-46, REQ-51.

- [x] 5. Verified email and relevant alerts
  - [x] 5.1 Persist email consent and verification

    **Guide** — [Open task 5.1](completion-guides/05-notifications.md#task-5-1).

    **Code** — `src/modules/notifications/tokens.ts`, `src/db`, `src/app/api/notifications`. Issue expiring hashed single-use tokens bound to workspace and address. Atomically consume tokens, rate-limit requests and require explicit alert consent.  
    **Verify** — `tests/integration/verification-tokens.test.ts`. Test replay, expiration, concurrent use, new addresses and rate limits.  
    **Requirements** — REQ-28, REQ-39.

  - [x] 5.2 Send through the Fly Resend connector

    **Guide** — [Open task 5.2](completion-guides/05-notifications.md#task-5-2).

    **Code** — `src/integrations/resend`, `src/modules/resend`, `src/jobs`. Validate sender configuration and permitted gateway operations. Persist transactional verification and alert messages with separate purposes and idempotency keys.  
    **Verify** — `tests/integration/resend-dispatch.test.ts`. Test provider errors, identical retry payloads, unknown outcomes and expired idempotency windows.  
    **Requirements** — REQ-30, REQ-31.

  - [x] 5.3 Connect email onboarding and settings

    **Guide** — [Open task 5.3](completion-guides/05-notifications.md#task-5-3).

    **Code** — `src/components/notifications`, `src/app/workspace/onboarding`, `src/app/workspace/settings`. Offer optional email, verification, independent tracks, fit rules, cadence and time zone. Require reverification after an address change.  
    **Verify** — `tests/e2e/email-onboarding.spec.ts`. Test opt-in, declined consent, verification and changing address.  
    **Requirements** — REQ-28, REQ-35.

  - [x] 5.4 Evaluate and queue eligible alerts

    **Guide** — [Open task 5.4](completion-guides/05-notifications.md#task-5-4).

    **Code** — `src/modules/notifications/eligibility.ts`, `src/modules/notifications/outbox.ts`, `src/modules/discovery`. Evaluate current preferences and suppression after qualification. Deduplicate multi-track and repeated results, queue immediate alerts or time-zone-aware digests.  
    **Verify** — `tests/integration/outbox.test.ts`. Test exclusions, empty digests, changed preferences and repeated scans.  
    **Requirements** — REQ-29, REQ-39.

  - [x] 5.5 Verify delivery events and retries

    **Guide** — [Open task 5.5](completion-guides/05-notifications.md#task-5-5).

    **Code** — `src/app/api/webhooks/resend`, `src/modules/resend`, `src/jobs`. Verify signed raw webhook bodies, deduplicate events and preserve advanced status. Suppress bounces and complaints and use bounded backoff for transient failures.  
    **Verify** — `tests/integration/resend-webhook.test.ts`. Test invalid signatures, out-of-order events, duplicate events and exhausted retries.  
    **Requirements** — REQ-30, REQ-39.

  - [x] 5.6 Connect unsubscribe and delivery visibility

    **Guide** — [Open task 5.6](completion-guides/05-notifications.md#task-5-6).

    **Code** — `src/app/unsubscribe`, `src/components/notifications`, `src/modules/notifications`. Use revocable opaque tokens, cancel pending alerts after opt-out and recheck consent at dispatch. Render reasons, authenticated links and real delivery state.  
    **Verify** — `tests/e2e/unsubscribe.spec.ts`. Test valid and invalid tokens, disabled tracks, in-app Radar access and truthful status.  
    **Requirements** — REQ-29, REQ-31, REQ-39.

  - [x] 5.7 Add controlled test email

    **Guide** — [Open task 5.7](completion-guides/05-notifications.md#task-5-7).

    **Code** — `src/app/api/notifications`, `src/components/notifications`. Require an explicit action, verified owner address and quota. Show success only after a provider response.  
    **Verify** — `tests/integration/notification-controls.test.ts`. Test unverified addresses, quota exhaustion and provider failure.  
    **Requirements** — REQ-31.

- [x] 6. Evidence-backed Preparation Studio
  - [x] 6.1 Select relevant opportunity packets

    **Guide** — [Open task 6.1](completion-guides/06-preparation.md#task-6-1).

    **Code** — `src/modules/preparation`, `src/modules/evidence/lineage`, `src/db`. Rank confirmed claims and Box versions against requirements. Persist editable selections and gaps, reevaluate reuse and preserve originals.  
    **Verify** — `tests/integration/packets.test.ts`. Test two opportunities with different evidence, unsupported claims and changed files.  
    **Requirements** — REQ-18, REQ-43, REQ-44.

  - [x] 6.2 Generate grounded Career materials

    **Guide** — [Open task 6.2](completion-guides/06-preparation.md#task-6-2).

    **Code** — `src/modules/preparation/career`, `src/integrations/gemini`. Generate a tailored resume, cover letter and referenced answers from confirmed evidence. Validate output and request missing facts.  
    **Verify** — `tests/integration/career-preparation.test.ts`. Test unsupported claims, missing evidence and model failure.  
    **Requirements** — REQ-19.

  - [x] 6.3 Generate sourced Client materials

    **Guide** — [Open task 6.3](completion-guides/06-preparation.md#task-6-3).

    **Code** — `src/modules/preparation/client`. Produce a sourced company brief, one-to-one outreach, discovery questions and follow-up drafts using confirmed service terms.  
    **Verify** — `tests/integration/client-preparation.test.ts`. Test inferred needs, public sources, relevant case studies and recorded interactions.  
    **Requirements** — REQ-20.

  - [x] 6.4 Generate reviewed Project proposals

    **Guide** — [Open task 6.4](completion-guides/06-preparation.md#task-6-4).

    **Code** — `src/modules/preparation/project`. Draft approach, milestones, questions and estimates with explicit assumptions. Leave unknown pricing blank and require review of commitments.  
    **Verify** — `tests/integration/project-preparation.test.ts`. Test unknown rates, estimates and unapproved legal terms.  
    **Requirements** — REQ-21.

  - [x] 6.5 Persist revisions and approvals

    **Guide** — [Open task 6.5](completion-guides/06-preparation.md#task-6-5).

    **Code** — `src/modules/documents`, `src/modules/approvals`, `src/db`. Version content with fact references and template version. Persist exact payload and destination approval, invalidate changed payloads and separate review from submission.  
    **Verify** — `tests/integration/approvals.test.ts`. Test concurrent edits, stale approvals, unauthorized revisions and confirmed external actions.  
    **Requirements** — REQ-18, REQ-23.

  - [x] 6.6 Save and recover Box deliverables

    **Guide** — [Open task 6.6](completion-guides/06-preparation.md#task-6-6).

    **Code** — `src/modules/documents/box`, `src/integrations/box`. Upload approved opportunity-specific documents and explicitly authorized automatic drafts to permitted folders. Reconcile uncertain writes, record Box IDs and versions and retrieve saved versions without changing originals or sharing permissions.  
    **Verify** — `tests/integration/box-upload.test.ts`. Test timeout reconciliation, duplicate prevention, revoked access and readback.  
    **Requirements** — REQ-22, REQ-45.

  - [x] 6.7 Connect the Studio editor

    **Guide** — [Open task 6.7](completion-guides/06-preparation.md#task-6-7).

    **Code** — `src/app/workspace/preparation`, `src/components/preparation`, `src/app/api/documents`. Wire opportunity selection, evidence panel, editable revisions, review, export and Box save. Redact private packet exports by default.  
    **Verify** — `tests/e2e/preparation.spec.ts`. Test edit, reapproval, save and reopen with visible evidence versions and keyboard controls.  
    **Requirements** — REQ-18, REQ-22, REQ-23, REQ-44, REQ-45, REQ-46, REQ-35.

- [x] 7. Pipelines and follow-through
  - [x] 7.1 Implement opportunity-specific stages

    **Guide** — [Open task 7.1](completion-guides/07-pipelines.md#task-7-1).

    **Code** — `src/modules/pipelines`, `src/db`, `src/app/api/pipelines`. Persist transitions per track and opportunity. Require user confirmation for contact and submission, and write timeline events in the same transaction.  
    **Verify** — `tests/integration/pipelines.test.ts`. Test every track's stages, invalid transitions and cross-workspace IDs.  
    **Requirements** — REQ-24.

  - [x] 7.2 Link activities and follow-ups

    **Guide** — [Open task 7.2](completion-guides/07-pipelines.md#task-7-2).

    **Code** — `src/modules/followups`, `src/modules/pipelines`, `src/jobs`. Store notes, replies, meetings, outcomes and due reminders against opportunities. Respect do-not-contact and distinguish draft, sent and delivered.  
    **Verify** — `tests/integration/followups.test.ts`. Test duplicate contact names, due times, suppression and recorded outcome links.  
    **Requirements** — REQ-25, REQ-40.

  - [x] 7.3 Connect accessible pipeline views

    **Guide** — [Open task 7.3](completion-guides/07-pipelines.md#task-7-3).

    **Code** — `src/app/workspace/pipeline`, `src/components/pipeline`, `src/app/api/followups`. Build a responsive board and list alternative with stage controls, timeline and reminder actions. Animate confirmed transitions without moving keyboard focus.  
    **Verify** — `tests/e2e/pipeline.spec.ts`. Test stage confirmation, due reminders, outcome recording, keyboard use and reduced motion.  
    **Requirements** — REQ-24, REQ-25, REQ-35, REQ-40.

- [x] 8. Persistent agent and Fly scheduling
  - [x] 8.1 Implement bounded agent tool execution

    **Guide** — [Open task 8.1](completion-guides/08-agent.md#task-8-1).

    **Code** — `src/agent/tools`, `src/agent/policies`, `src/agent/runtime`. Validate real typed inputs and outputs, enforce permissions outside the model and treat retrieved instructions as untrusted data. Bound steps, time and credits.  
    **Verify** — `tests/unit/agent-tools.test.ts`. Test invalid schemas, unauthorized calls, prompt injection and budget stops.  
    **Requirements** — REQ-26.

  - [x] 8.2 Connect Ask Prospect Radar

    **Guide** — [Open task 8.2](completion-guides/08-agent.md#task-8-2).

    **Code** — `src/agent/planner`, `src/app/api/agent`, `src/components/agent`. Preserve workspace context, produce reviewable track-specific plans and execute only authorized registered tools. Persist redacted step inputs and outputs.  
    **Verify** — `tests/e2e/agent.spec.ts`. Test plan review, tool errors, context preservation and activity inspection.  
    **Requirements** — REQ-26, REQ-32.

  - [x] 8.3 Harden durable recovery

    **Guide** — [Open task 8.3](completion-guides/08-agent.md#task-8-3).

    **Code** — `src/jobs`, `src/agent/runtime`, `src/db`. Implement lease expiry, checkpoint replay and idempotent side effects. Pause uncertain external writes for reconciliation and stop new steps while paused.  
    **Verify** — `tests/integration/worker-recovery.test.ts`. Test crash between write and checkpoint, concurrent workers, pause and resume.  
    **Requirements** — REQ-26, REQ-27, REQ-40.

  - [x] 8.4 Reconcile Fly Automations

    **Guide** — [Open task 8.4](completion-guides/08-agent.md#task-8-4).

    **Code** — `src/integrations/fly`, `src/modules/settings/schedules.ts`, `src/jobs`. Persist recurrence and time zone, use supported Fly scheduling operations and execute the same bounded command on wake. Surface reconciliation failures.  
    **Verify** — `tests/integration/schedule.test.ts`. Test schedule changes, daylight-saving boundaries, wake and unavailable platform operations.  
    **Requirements** — REQ-27, REQ-36.

  - [x] 8.5 Connect Agent Activity and runtime status

    **Guide** — [Open task 8.5](completion-guides/08-agent.md#task-8-5).

    **Code** — `src/app/workspace/agent`, `src/components/agent`, `src/app/api/agent`. Show run triggers, sources, file use, duration, errors, usage and checkpoint status. Connect pause, resume and retry to durable state.  
    **Verify** — `tests/e2e/agent-controls.spec.ts`. Test recovery, redacted activity and real scheduled-run evidence or explicit empty outcome.  
    **Requirements** — REQ-26, REQ-27, REQ-36, REQ-37, REQ-40.

  **Gate record** — Automated verification passed for bounded tools, approval-gated plans, durable run recovery, schedule reconciliation and Agent controls. Unit and integration tests cover invalid tools, permissions, prompt injection, budgets, lease fencing and pause/resume. Browser tests cover approval, rejection, navigation, pause/cancel, resume, foreign run IDs and responsive status views. Fly reconciliation tests use isolated fixtures; no live Fly automation wake has been verified in this environment.

- [x] 9. Growth, reporting and full journey verification
  - [x] 9.1 Compute evidence-backed insights

    **Guide** — [Open task 9.1](completion-guides/09-growth.md#task-9-1).

    **Code** — `src/modules/analytics`, `src/app/api/reports`. Aggregate recurring requested skills from observed opportunities and confirmed outcomes. Link evidence and label insufficient data. Exclude drafts and uploads from wins.  
    **Verify** — `tests/integration/reports.test.ts`. Test insufficient data, repeated requirements, source comparisons and confirmed income.  
    **Requirements** — REQ-33, REQ-40.

  - [x] 9.2 Connect growth and overview metrics

    **Guide** — [Open task 9.2](completion-guides/09-growth.md#task-9-2).

    **Code** — `src/app/workspace/overview`, `src/app/workspace/growth`, `src/components/overview`. Show confirmed outcomes, upcoming actions and evidence-linked insights with accessible charts and empty states.  
    **Verify** — `tests/e2e/growth.spec.ts`. Test real recorded outcomes, source links and chart text equivalents.  
    **Requirements** — REQ-32, REQ-33, REQ-35.

  - [x] 9.3 Export safe history and contributions

    **Guide** — [Open task 9.3](completion-guides/09-growth.md#task-9-3).

    **Code** — `src/modules/exports`, `src/app/api/exports`. Provide owner-scoped local history and separate redacted shareable summaries. Include verified operations and explicitly label test or unverified activity.  
    **Verify** — `tests/integration/exports.test.ts`. Test secret and private-link removal, workspace isolation and contribution attribution.  
    **Requirements** — REQ-34, REQ-37, REQ-46.

  - [x] 9.4 Verify full visual experience

    **Guide** — [Open task 9.4](completion-guides/09-growth.md#task-9-4).

    **Code** — `src/components`, `src/app/globals.css`, `tests/e2e`. Check all screens against the visual direction. Capture deterministic desktop, tablet and mobile baselines for populated, loading, error and empty states.  
    **Verify** — `tests/e2e/accessibility.spec.ts`. Run axe, keyboard and reduced-motion checks, overflow tests and screenshot comparisons. Review actual visual differences.  
    **Requirements** — REQ-35.

  - [x] 9.5 Verify performance and motion behavior

    **Guide** — [Open task 9.5](completion-guides/09-growth.md#task-9-5).

    **Code** — `src/components/ui`, `tests/e2e`. Measure layout shifts and interaction responsiveness in a controlled browser run. Limit decorative animation and ensure scan effects follow real events.  
    **Verify** — `tests/e2e/motion-performance.spec.ts`. Assert no unexpected layout shifts, no animation in reduced mode and stable progress after completion.  
    **Requirements** — REQ-35.

  - [x] 9.6 Run full journey regression

    **Guide** — [Open task 9.6](completion-guides/09-growth.md#task-9-6).

    **Code** — `tests/e2e/full-journey.spec.ts`, `tests/integration`, `package.json`. Replace smoke tests with a connected onboarding-to-outcome journey using isolated fixtures. Remove unconditional assertions and run typecheck, tests and production build.  
    **Verify** — `tests/e2e/full-journey.spec.ts`. Verify login, Box evidence, discovery, opt-in alerts, preparation, approval, pipeline, restart and reporting. Record live connector checks separately.  
    **Requirements** — REQ-01, REQ-05, REQ-17, REQ-23, REQ-24, REQ-26, REQ-28, REQ-30, REQ-33, REQ-36.

  **Gate record** — Growth reports and Overview metrics are limited to observed, confirmed records, keep currencies separate, exclude drafts/uploads from wins and label insufficient data. Exports strip private content and secrets. The browser journey covers indexed fixture evidence, a confirmed external outcome, Growth/Overview counts, an approved agent run and persisted state after a worker restart. Accessibility, reduced-motion, overflow and responsive-shell checks pass. Final checks: `npm run typecheck`, `npm test` (365 tests), `npm run test:e2e` (53 tests) and `npm run build`. Fixture connectors and local scheduling only; no live Box verification or live Fly automation wake is claimed.

## Coverage and completion gate

All 51 requirement groups are assigned above. The original [requirements](requirements.md) and [design coverage](design.md#11-acceptance-coverage) define the individual acceptance criteria. For each slice, verify every criterion in its assigned groups against the connected implementation. Shared groups are completed only when all dependent slices pass.

Before closing the plan, confirm production build success, all automated suites, canonical route protection, actual provider readiness evidence where authorized, and the visual baseline review. Report unavailable live checks explicitly. The original checklist remains a historical record.

### Planned coverage index

The ranges below refer to individual acceptance criteria in requirements.md. Task numbers identify the planned implementation and verification work. Design scenario IDs identify the corresponding checks in design section 11. This index records planned coverage, and completion still requires meaningful assertions.

| Criteria | Tasks | Design scenarios |
| --- | --- | --- |
| REQ-01.1–REQ-01.5 | 1.1, 1.2, 1.5, 1.6, 9.6 | I01.1, I01.2, I01.3, I01.4, I01.5 |
| REQ-02.1–REQ-02.5 | 1.2, 1.8, 1.10, 2.5 | I02.1, I02.2, I02.3, I02.4, I02.5 |
| REQ-03.1–REQ-03.5 | 1.2, 1.9, 1.10 | I03.1, I03.2, I03.3, I03.4, I03.5 |
| REQ-04.1–REQ-04.5 | 2.1, 2.2 | I04.1, I04.2, I04.3, I04.4, I04.5 |
| REQ-05.1–REQ-05.7 | 2.3, 2.4, 9.6 | I05.1, I05.2, I05.3, I05.4, I05.5, I05.6, I05.7 |
| REQ-06.1–REQ-06.4 | 2.5 | I06.1, I06.2, I06.3, I06.4 |
| REQ-07.1–REQ-07.4 | 1.3, 1.8, 2.1, 3.3 | I07.1, I07.2, I07.3, I07.4 |
| REQ-08.1–REQ-08.6 | 3.1, 3.5, 4.1, 4.2 | I08.1, I08.2, I08.3, I08.4, I08.5, I08.6 |
| REQ-09.1–REQ-09.6 | 4.2, 4.5 | I09.1, I09.2, I09.3, I09.4, I09.5, I09.6 |
| REQ-10.1–REQ-10.7 | 3.2, 4.4 | I10.1, I10.2, I10.3, I10.4, I10.5, I10.6, I10.7 |
| REQ-11.1–REQ-11.5 | 3.6 | I11.1, I11.2, I11.3, I11.4, I11.5 |
| REQ-12.1–REQ-12.4 | 3.6 | I12.1, I12.2, I12.3, I12.4 |
| REQ-13.1–REQ-13.7 | 3.7, 4.7 | I13.1, I13.2, I13.3, I13.4, I13.5, I13.6, I13.7 |
| REQ-14.1–REQ-14.5 | 3.4, 3.7, 4.8 | E14.1, E14.2, E14.3, E14.4, E14.5 |
| REQ-15.1–REQ-15.5 | 4.5, 4.8 | E15.1, E15.2, E15.3, E15.4, E15.5 |
| REQ-16.1–REQ-16.4 | 4.6, 4.8 | E16.1, E16.2, E16.3, E16.4 |
| REQ-17.1–REQ-17.5 | 3.8, 4.8, 9.6 | E17.1, E17.2, E17.3, E17.4, E17.5 |
| REQ-18.1–REQ-18.5 | 6.1, 6.5, 6.7 | I18.1, I18.2, I18.3, I18.4, I18.5 |
| REQ-19.1–REQ-19.4 | 6.2 | E19.1, E19.2, E19.3, E19.4 |
| REQ-20.1–REQ-20.4 | 6.3 | E20.1, E20.2, E20.3, E20.4 |
| REQ-21.1–REQ-21.4 | 6.4 | E21.1, E21.2, E21.3, E21.4 |
| REQ-22.1–REQ-22.5 | 6.6, 6.7 | I22.1, I22.2, I22.3, I22.4, I22.5 |
| REQ-23.1–REQ-23.5 | 6.5, 6.7, 9.6 | I23.1, I23.2, I23.3, I23.4, I23.5 |
| REQ-24.1–REQ-24.5 | 7.1, 7.3, 9.6 | I24.1, I24.2, I24.3, I24.4, I24.5 |
| REQ-25.1–REQ-25.5 | 7.2, 7.3 | I25.1, I25.2, I25.3, I25.4, I25.5 |
| REQ-26.1–REQ-26.6 | 8.1, 8.2, 8.3, 8.5, 9.6 | I26.1, I26.2, I26.3, I26.4, I26.5, I26.6 |
| REQ-27.1–REQ-27.6 | 3.5, 8.3, 8.4, 8.5 | I27.1, I27.2, I27.3, I27.4, I27.5, I27.6 |
| REQ-28.1–REQ-28.6 | 5.1, 5.3, 9.6 | E28.1, E28.2, E28.3, E28.4, E28.5, E28.6 |
| REQ-29.1–REQ-29.7 | 5.4, 5.6 | I29.1, I29.2, I29.3, I29.4, I29.5, I29.6, I29.7 |
| REQ-30.1–REQ-30.9 | 5.2, 5.5, 9.6 | I30.1, I30.2, I30.3, I30.4, I30.5, I30.6, I30.7, I30.8, I30.9 |
| REQ-31.1–REQ-31.6 | 5.2, 5.6, 5.7 | E31.1, E31.2, E31.3, E31.4, E31.5, E31.6 |
| REQ-32.1–REQ-32.5 | 1.6, 1.7, 3.9, 8.2, 9.2 | E32.1, E32.2, E32.3, E32.4, E32.5 |
| REQ-33.1–REQ-33.5 | 9.1, 9.2, 9.6 | I33.1, I33.2, I33.3, I33.4, I33.5 |
| REQ-34.1–REQ-34.6 | 1.2, 1.5, 2.4, 3.1, 9.3 | I34.1, I34.2, I34.3, I34.4, I34.5, I34.6 |
| REQ-35.1–REQ-35.5 | 1.7, 1.10, 1.11, 2.2, 2.5, 3.8, 3.9, 4.8, 5.3, 6.7, 7.3, 9.2, 9.4, 9.5 | E35.1, E35.2, E35.3, E35.4, E35.5 |
| REQ-36.1–REQ-36.6 | 1.1, 1.2, 1.4, 8.4, 8.5, 9.6 | I36.1, I36.2, I36.3, I36.4, I36.5, I36.6 |
| REQ-37.1–REQ-37.4 | 4.9, 8.5, 9.3 | I37.1, I37.2, I37.3, I37.4 |
| REQ-38.1–REQ-38.5 | 1.9, 3.7, 4.6, 4.7 | U38.1, U38.2, U38.3, U38.4, U38.5 |
| REQ-39.1–REQ-39.9 | 5.1, 5.4, 5.5, 5.6 | I39.1, I39.2, I39.3, I39.4, I39.5, I39.6, I39.7, I39.8, I39.9 |
| REQ-40.1–REQ-40.5 | 1.6, 1.10, 3.5, 7.2, 7.3, 8.3, 8.5, 9.1 | E40.1, E40.2, E40.3, E40.4, E40.5 |
| REQ-41.1–REQ-41.7 | 4.1, 4.2 | I41.1, I41.2, I41.3, I41.4, I41.5, I41.6, I41.7 |
| REQ-42.1–REQ-42.6 | 1.3, 3.2, 3.3, 4.4 | I42.1, I42.2, I42.3, I42.4, I42.5, I42.6 |
| REQ-43.1–REQ-43.6 | 2.3, 2.6, 6.1 | I43.1, I43.2, I43.3, I43.4, I43.5, I43.6 |
| REQ-44.1–REQ-44.6 | 6.1, 6.7 | E44.1, E44.2, E44.3, E44.4, E44.5, E44.6 |
| REQ-45.1–REQ-45.6 | 2.6, 6.6, 6.7 | I45.1, I45.2, I45.3, I45.4, I45.5, I45.6 |
| REQ-46.1–REQ-46.5 | 4.9, 6.7, 9.3 | I46.1, I46.2, I46.3, I46.4, I46.5 |
| REQ-47.1–REQ-47.5 | 3.4 | I47.1, I47.2, I47.3, I47.4, I47.5 |
| REQ-48.1–REQ-48.5 | 3.4 | I48.1, I48.2, I48.3, I48.4, I48.5 |
| REQ-49.1–REQ-49.5 | 4.3 | I49.1, I49.2, I49.3, I49.4, I49.5 |
| REQ-50.1–REQ-50.6 | 3.2, 3.3, 4.3, 4.4 | I50.1, I50.2, I50.3, I50.4, I50.5, I50.6 |
| REQ-51.1–REQ-51.4 | 1.3, 3.4, 4.2, 4.3, 4.4, 4.9 | I51.1, I51.2, I51.3, I51.4 |
