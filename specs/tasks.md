> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Prospect Radar implementation tasks

**Stage** — 3, task draft  
**Review** — Pending, spec-tasks-review  
**Inputs** — [Requirements](requirements.md) and [technical design](design.md)  
**Approval record** — The user authorized task generation and requested Fly connector use whenever supported.

## Execution rules

Complete slices in order. Within each slice, work through the numbered subtasks and run the named automated checks. Each path is proposed. Design section 11 supplies the named acceptance scenarios referenced below. Write failing tests first where practical, then connect the implementation to its entry points. Mark a task complete only after its checks pass. A parent is complete when all its subtasks and slice regression checks pass.

Use Fly Sprites connectors for supported external operations, including Box, Resend, Gemini and discovery providers. Resolve and authorize routes server-side. Use the local development environment for source edits, dependency management, SQLite, parsers and automated tests. Use approved public board APIs only where no suitable connector exists. Unsupported gateway routes remain unavailable or use an eligible supported connector. Never silently switch to paid access or bypass source restrictions. Live connector checks require authorization, free allowance and bounded usage; isolated test doubles verify failure cases. Record unverified integrations honestly. No deployment or manual demo is part of these coding tasks.

For each task, the named test file is the primary automated check. Acceptance IDs link to the exact scenarios in design section 11. Run the relevant unit, integration or browser suite and the earlier slice regressions before advancing. Additional criteria repeated on integration tasks verify the connected workflow.

## Ordered coding tasks

- [x] 1. Authenticated profile and multi-track onboarding
  - [x] 1.1 Initialize the Node workspace

    **Code** — `package.json`, `tsconfig.json`, `src/app`. Set up strict TypeScript, Next.js, React, Tailwind, Vitest and Playwright with locked compatible dependencies and Node runtime routes.  
    **Verify** — `tests/unit/runtime.test.ts` using design scenarios I36.1, I36.2.  
    **Requirements** — REQ-36.1, REQ-36.2. Design sections 3–9 and 11.

  - [x] 1.2 Create durable workspace storage

    **Code** — `src/db`, `src/lib/config.ts`. Add Drizzle migrations, SQLite WAL, foreign keys and durable path configuration with restart-safe initialization.  
    **Verify** — `tests/integration/storage.test.ts` using design scenarios I36.3.  
    **Requirements** — REQ-36.3. Design sections 3–9 and 11.

  - [x] 1.3 Configure durable Fly runtime services

    **Code** — `src/integrations/fly`, `src/jobs`, `src/lib/config.ts`. Implement validated service configuration for the authenticated HTTP port and private worker on a named Sprite with durable storage.  
    **Verify** — `tests/integration/fly-runtime.test.ts` using design scenarios I36.1, I36.2, I36.5.  
    **Requirements** — REQ-36.1, REQ-36.2, REQ-36.5. Design sections 3–9 and 11.

  - [x] 1.4 Implement owner authentication

    **Code** — `src/lib/session.ts`, `src/modules/auth`. Validate owner credentials, hash session tokens, enforce expiry, revocation, throttling and CSRF protection.  
    **Verify** — `tests/integration/auth.test.ts` using design scenarios I01.1, I01.2, I01.3, I01.4, I01.5.  
    **Requirements** — REQ-01.1, REQ-01.2, REQ-01.3, REQ-01.4, REQ-01.5. Design sections 3–9 and 11.

  - [ ] 1.5 Protect workspace routes

    **Code** — `src/app/api`, `src/app/(workspace)`, `src/app/(auth)`. Connect login and logout forms and enforce workspace ownership on server reads and writes.  
    **Verify** — `tests/e2e/auth.spec.ts` using design scenarios I01.1, I01.2, I01.3, I01.4, I01.5.  
    **Requirements** — REQ-01.1, REQ-01.2, REQ-01.3, REQ-01.4, REQ-01.5. Design sections 3–9 and 11.

  - [x] 1.6 Add safe operational logging

    **Code** — `src/lib/logging.ts`, `src/lib/config.ts`. Validate server-only configuration and redact credentials and private content in structured logs.  
    **Verify** — `tests/unit/logging.test.ts` using design scenarios I34.1, I36.4, I36.5.  
    **Requirements** — REQ-34.1, REQ-36.4, REQ-36.5. Design sections 3–9 and 11.

  - [x] 1.7 Discover authorized connector gateways

    **Code** — `src/integrations/gateway`, `src/integrations/policies`. Resolve Sprite connector routes server-side and allowlist operations without exposing credentials.  
    **Verify** — `tests/integration/gateway.test.ts` using design scenarios I07.2, I07.4.  
    **Requirements** — REQ-07.2, REQ-07.4. Design sections 3–9 and 11.

  - [x] 1.8 Add model extraction adapter

    **Code** — `src/integrations/gemini`, `src/agent/policies`. Validate structured extraction, enforce data-processing consent and support manual entry when the model is unavailable.  
    **Verify** — `tests/integration/profile-model.test.ts` using design scenarios I02.1, I02.5.  
    **Requirements** — REQ-02.1, REQ-02.5. Design sections 3–9 and 11.

  - [x] 1.9 Persist reviewed profile facts

    **Code** — `src/modules/profile`, `src/db`. Store fact provenance, confidence, confirmation and last-checked time; exclude rejected facts.  
    **Verify** — `tests/integration/profile.test.ts` using design scenarios I02.2, I02.3, I02.4.  
    **Requirements** — REQ-02.2, REQ-02.3, REQ-02.4. Design sections 3–9 and 11.

  - [x] 1.10 Persist independent track settings

    **Code** — `src/modules/tracks`, `src/db`. Validate preferences per track, require activation confirmation and apply changes to future assessments and scheduling.  
    **Verify** — `tests/integration/tracks.test.ts` using design scenarios I03.1, I03.2, I03.3, I03.4, I03.5.  
    **Requirements** — REQ-03.1, REQ-03.2, REQ-03.3, REQ-03.4, REQ-03.5. Design sections 3–9 and 11.

  - [x] 1.11 Connect onboarding and resume

    **Code** — `src/components/onboarding`, `src/app/(workspace)/onboarding`. Wire profile review, manual editing, track settings and resumable saved steps into authenticated routes.  
    **Verify** — `tests/e2e/onboarding.spec.ts` using design scenarios I02.1, I02.2, I02.3, I02.4, I02.5, I03.1, I03.2, I03.3, I03.4, I03.5, E40.1.  
    **Requirements** — REQ-02.1, REQ-02.2, REQ-02.3, REQ-02.4, REQ-02.5, REQ-03.1, REQ-03.2, REQ-03.3, REQ-03.4, REQ-03.5, REQ-40.1. Design sections 3–9 and 11.

- [x] 2. Box consent, ingestion and evidence library
  - [x] 2.1 Implement connector status checks

    **Code** — `src/integrations`, `src/modules/settings`. Classify connected, setup, restricted, reauthorization and unavailable states; connect status guidance to Settings.  
    **Verify** — `tests/integration/connector-health.test.ts` using design scenarios I07.1, I07.2, I07.3, I07.4.  
    **Requirements** — REQ-07.1, REQ-07.2, REQ-07.3, REQ-07.4. Design sections 3–9 and 11.

  - [x] 2.2 Enforce Box workspace consent

    **Code** — `src/integrations/box`, `src/modules/box`. Explain grant scope, persist approved folder IDs, validate ancestry for every operation and show reconnect state.  
    **Verify** — `tests/integration/box-policy.test.ts` using design scenarios I04.1, I04.2, I04.3, I04.4, I04.5.  
    **Requirements** — REQ-04.1, REQ-04.2, REQ-04.3, REQ-04.4, REQ-04.5. Design sections 3–9 and 11.

  - [x] 2.3 Create approved Box folder structure

    **Code** — `src/modules/box`, `src/app/api/box`. Create the selected hierarchy only after approval and reconcile existing folders safely.  
    **Verify** — `tests/integration/box-folders.test.ts` using design scenarios I04.3.  
    **Requirements** — REQ-04.3. Design sections 3–9 and 11.

  - [x] 2.4 Extract supported document formats

    **Code** — `src/modules/evidence/parsers`. Parse bounded PDF, DOCX, TXT, Markdown, PPTX and XLSX inputs with safe temporary-file cleanup.  
    **Verify** — `tests/unit/parsers.test.ts` using design scenarios I05.2, I05.5, I34.2.  
    **Requirements** — REQ-05.2, REQ-05.5, REQ-34.2. Design sections 3–9 and 11.

  - [x] 2.5 Index selected Box versions

    **Code** — `src/modules/evidence`, `src/integrations/box`, `src/jobs`. Queue read-only extraction, record file/version/location and preserve confirmed facts when versions change.  
    **Verify** — `tests/integration/evidence-index.test.ts` using design scenarios I05.1, I05.2, I05.3, I05.4, I05.5, I05.6, I05.7.  
    **Requirements** — REQ-05.1, REQ-05.2, REQ-05.3, REQ-05.4, REQ-05.5, REQ-05.6, REQ-05.7. Design sections 3–9 and 11.

  - [x] 2.6 Add bounded OCR fallback

    **Code** — `src/modules/evidence/ocr.ts`, `src/jobs`. Detect image-only PDFs, run bounded local OCR and persist progress or actionable errors without blocking other files.  
    **Verify** — `tests/integration/ocr.test.ts` using design scenarios I05.3, I05.5.  
    **Requirements** — REQ-05.3, REQ-05.5. Design sections 3–9 and 11.

  - [x] 2.7 Review facts and search evidence

    **Code** — `src/modules/evidence`, `src/components/evidence`, `src/app/api/evidence`. Connect confirmation, search, local removal and source links with workspace authorization.  
    **Verify** — `tests/e2e/evidence.spec.ts` using design scenarios I06.1, I06.2, I06.3, I06.4, I05.4.  
    **Requirements** — REQ-06.1, REQ-06.2, REQ-06.3, REQ-06.4, REQ-05.4. Design sections 3–9 and 11.

  - [x] 2.8 Connect Box setup and indexing UI

    **Code** — `src/app/(workspace)/evidence`, `src/components/box`. Wire consent, file selection, job status and reconnect actions to the real Box service.  
    **Verify** — `tests/integration/box-setup.test.ts` using design scenarios I04.1, I04.2, I04.3, I04.4, I04.5, I05.1, I05.2, I05.3, I05.4, I05.5, I05.6, I05.7.  
    **Requirements** — REQ-04.1, REQ-04.2, REQ-04.3, REQ-04.4, REQ-04.5, REQ-05.1, REQ-05.2, REQ-05.3, REQ-05.4, REQ-05.5, REQ-05.6, REQ-05.7. Design sections 3–9 and 11.

- [x] 3. Public discovery and Radar for one track
  - [x] 3.1 Persist provider policy and usage ledger

    **Code** — `src/integrations/usage`, `src/modules/settings`, `src/db`. Track billing units, setup checks, shared allowances and reservations; stop at limits and label estimates.  
    **Verify** — `tests/integration/usage.test.ts` using design scenarios I10.1, I10.2, I10.3, I10.4, I10.5, I10.6, I10.7, I50.1, I50.2, I50.3, I50.4, I50.5, I50.6.  
    **Requirements** — REQ-10.1, REQ-10.2, REQ-10.3, REQ-10.4, REQ-10.5, REQ-10.6, REQ-10.7, REQ-50.1, REQ-50.2, REQ-50.3, REQ-50.4, REQ-50.5, REQ-50.6. Design sections 3–9 and 11.

  - [x] 3.2 Expose free-first routing settings

    **Code** — `src/components/settings`, `src/modules/discovery`. Save provider priorities, limits and eligibility evidence; disable unverified trials and paid overages by default.  
    **Verify** — `tests/integration/provider-settings.test.ts` using design scenarios I42.1, I42.2, I42.3, I42.4, I42.5, I42.6, I50.1, I50.2, I50.3, I50.4, I50.5, I50.6.  
    **Requirements** — REQ-42.1, REQ-42.2, REQ-42.3, REQ-42.4, REQ-42.5, REQ-42.6, REQ-50.1, REQ-50.2, REQ-50.3, REQ-50.4, REQ-50.5, REQ-50.6. Design sections 3–9 and 11.

  - [x] 3.3 Protect public URL retrieval

    **Code** — `src/lib/safe-http.ts`, `src/modules/sources`. Reject private addresses, disallowed schemes and unsafe redirects; enforce source restrictions and bounded responses.  
    **Verify** — `tests/unit/safe-http.test.ts` using design scenarios I08.6, I34.6.  
    **Requirements** — REQ-08.6, REQ-34.6. Design sections 3–9 and 11.

  - [x] 3.4 Plan career searches

    **Code** — `src/modules/discovery`, `src/agent/planner`. Build queries from confirmed facts and active preferences; prefer permitted structured public job-board records.  
    **Verify** — `tests/unit/career-plan.test.ts` using design scenarios I08.1, I08.4, E14.1.  
    **Requirements** — REQ-08.1, REQ-08.4, REQ-14.1. Design sections 3–9 and 11.

  - [x] 3.5 Implement public job-board adapter

    **Code** — `src/integrations/job-boards`. Read supported public board APIs with bounded requests and preserve original application URLs and source metadata.  
    **Verify** — `tests/integration/job-boards.test.ts` using design scenarios I08.4, I11.1, I11.2, I11.3, I11.4, I11.5.  
    **Requirements** — REQ-08.4, REQ-11.1, REQ-11.2, REQ-11.3, REQ-11.4, REQ-11.5. Design sections 3–9 and 11.

  - [x] 3.6 Implement Exa gateway search and contents

    **Code** — `src/integrations/exa`. Use approved search and budgeted contents routes, cache evidence and account for setup checks and fallback.  
    **Verify** — `tests/integration/exa.test.ts` using design scenarios I47.1, I47.2, I47.3, I47.4, I47.5.  
    **Requirements** — REQ-47.1, REQ-47.2, REQ-47.3, REQ-47.4, REQ-47.5. Design sections 3–9 and 11.

  - [x] 3.7 Implement SerpApi Google Jobs route

    **Code** — `src/integrations/serpapi`. Bound search and pagination, map employer and application links, and redact injected query credentials.  
    **Verify** — `tests/integration/serpapi.test.ts` using design scenarios I48.1, I48.2, I48.3, I48.4, I48.5.  
    **Requirements** — REQ-48.1, REQ-48.2, REQ-48.3, REQ-48.4, REQ-48.5. Design sections 3–9 and 11.

  - [x] 3.8 Validate connector readiness

    **Code** — `src/integrations/validation`, `src/app/api/connectors`. Gate readiness on budgeted real permitted search evidence, keep unexercised routes unverified and record usage.  
    **Verify** — `tests/integration/connector-validation.test.ts` using design scenarios I51.1, I51.2, I51.3, I51.4.  
    **Requirements** — REQ-51.1, REQ-51.2, REQ-51.3, REQ-51.4. Design sections 3–9 and 11.

  - [x] 3.9 Normalize and persist career results

    **Code** — `src/modules/opportunities`, `src/modules/sources`. Canonicalize identities, merge observations and retain original source links, freshness and availability.  
    **Verify** — `tests/integration/normalize.test.ts` using design scenarios I12.1, I12.2, I12.3, I12.4, I11.1, I11.2, I11.3, I11.4, I11.5.  
    **Requirements** — REQ-12.1, REQ-12.2, REQ-12.3, REQ-12.4, REQ-11.1, REQ-11.2, REQ-11.3, REQ-11.4, REQ-11.5. Design sections 3–9 and 11.

  - [x] 3.10 Score and display career opportunities

    **Code** — `src/modules/qualification`, `src/components/radar`, `src/app/(workspace)/radar`. Apply career preferences and evidence, persist explanations and show details, empty states and next actions.  
    **Verify** — `tests/e2e/career-radar.spec.ts` using design scenarios E14.1, E14.2, E14.3, E14.4, E14.5, E17.1, E17.2, E17.3, E17.4, E17.5, U38.1.  
    **Requirements** — REQ-14.1, REQ-14.2, REQ-14.3, REQ-14.4, REQ-14.5, REQ-17.1, REQ-17.2, REQ-17.3, REQ-17.4, REQ-17.5, REQ-38.1. Design sections 3–9 and 11.

  - [x] 3.11 Implement the initial durable scan worker

    **Code** — `src/jobs`, `src/agent/runtime`, `src/db`. Claim queued scans with expiring leases, checkpoint completed steps and persist partial results before connecting the manual scan route.  
    **Verify** — `tests/integration/scan-worker.test.ts` using design scenarios I27.3, I27.4, I27.5.  
    **Requirements** — REQ-27.3, REQ-27.4, REQ-27.5. Design sections 3–9 and 11.

  - [x] 3.12 Connect manual scan to the worker

    **Code** — `src/jobs`, `src/modules/discovery`, `src/app/api/scans`. Enqueue a bounded scan, persist progress and results, and expose partial failures and manual entry.  
    **Verify** — `tests/e2e/manual-scan.spec.ts` using design scenarios I08.1, I08.2, I08.3, I08.4, I08.5, I08.6, E17.1, E17.2, E17.3, E17.4, E17.5.  
    **Requirements** — REQ-08.1, REQ-08.2, REQ-08.3, REQ-08.4, REQ-08.5, REQ-08.6, REQ-17.1, REQ-17.2, REQ-17.3, REQ-17.4, REQ-17.5. Design sections 3–9 and 11.

- [x] 4. Multi-track routing and qualification
  - [x] 4.1 Compare eligible providers and fail over

    **Code** — `src/modules/discovery/router`, `src/integrations/usage`. Select by operation, source policy, cache and allowance; respect retry guidance and prohibit access-denial bypass.  
    **Verify** — `tests/integration/routing.test.ts` using design scenarios I08.1, I08.2, I08.3, I08.4, I08.5, I08.6, I41.1, I41.2, I41.3, I41.4, I41.5, I41.6, I41.7.  
    **Requirements** — REQ-08.1, REQ-08.2, REQ-08.3, REQ-08.4, REQ-08.5, REQ-08.6, REQ-41.1, REQ-41.2, REQ-41.3, REQ-41.4, REQ-41.5, REQ-41.6, REQ-41.7. Design sections 3–9 and 11.

  - [x] 4.2 Add Tavily and Firecrawl operations

    **Code** — `src/integrations/tavily`, `src/integrations/firecrawl`. Connect supported search, extraction and mapping routes through budgeted gateway operations.  
    **Verify** — `tests/integration/search-extract.test.ts` using design scenarios I09.1, I09.2, I41.1, I41.2, I41.3, I41.4, I41.5, I41.6, I41.7.  
    **Requirements** — REQ-09.1, REQ-09.2, REQ-41.1, REQ-41.2, REQ-41.3, REQ-41.4, REQ-41.5, REQ-41.6, REQ-41.7. Design sections 3–9 and 11.

  - [x] 4.3 Add Geonode and Hyperbrowser routes

    **Code** — `src/integrations/geonode`, `src/integrations/hyperbrowser`. Use approved search or retrieval operations for documented gaps, with free eligibility and source policy checks.  
    **Verify** — `tests/integration/specialist-search.test.ts` using design scenarios I08.3, I41.1, I41.2, I41.3, I41.4, I41.5, I41.6, I41.7, I42.1, I42.2, I42.3, I42.4, I42.5, I42.6.  
    **Requirements** — REQ-08.3, REQ-41.1, REQ-41.2, REQ-41.3, REQ-41.4, REQ-41.5, REQ-41.6, REQ-41.7, REQ-42.1, REQ-42.2, REQ-42.3, REQ-42.4, REQ-42.5, REQ-42.6. Design sections 3–9 and 11.

  - [x] 4.4 Add optional specialist connectors

    **Code** — `src/integrations/linkup`, `src/integrations/browserbase`, `src/integrations/clay`. Implement supported Linkup search/fetch, bounded Browserbase sessions with release, and public business-field Clay research.  
    **Verify** — `tests/integration/optional-connectors.test.ts` using design scenarios I49.1, I49.2, I49.3, I49.4, I49.5.  
    **Requirements** — REQ-49.1, REQ-49.2, REQ-49.3, REQ-49.4, REQ-49.5. Design sections 3–9 and 11.

  - [x] 4.5 Add optional Parallel search and extract

    **Code** — `src/integrations/parallel`, `src/modules/discovery/router`. Connect supported search and extract routes with bounded modes and result counts, verified free eligibility and usage accounting.  
    **Verify** — `tests/integration/parallel.test.ts` using design scenarios I41.1, I41.2, I42.3, I50.2.  
    **Requirements** — REQ-41.1, REQ-41.2, REQ-42.3, REQ-50.2. Design sections 3–9 and 11.

  - [x] 4.6 Investigate public business signals

    **Code** — `src/modules/sources`, `src/modules/discovery`. Retrieve original announcements and relevant service or procurement pages; distinguish inferred need from published requests.  
    **Verify** — `tests/integration/business-signals.test.ts` using design scenarios I09.1, I09.2, I09.3, I09.4, I09.5, I09.6, E15.1, E15.2, E15.3, E15.4, E15.5.  
    **Requirements** — REQ-09.1, REQ-09.2, REQ-09.3, REQ-09.4, REQ-09.5, REQ-09.6, REQ-15.1, REQ-15.2, REQ-15.3, REQ-15.4, REQ-15.5. Design sections 3–9 and 11.

  - [x] 4.7 Discover project opportunities

    **Code** — `src/modules/discovery`, `src/modules/opportunities`. Plan project queries around deliverables, eligibility, deadlines and commercial preferences; preserve source evidence.  
    **Verify** — `tests/integration/project-discovery.test.ts` using design scenarios E16.1, E16.2, E16.3, E16.4.  
    **Requirements** — REQ-16.1, REQ-16.2, REQ-16.3, REQ-16.4. Design sections 3–9 and 11.

  - [x] 4.8 Implement track-specific qualification

    **Code** — `src/modules/qualification`. Calculate validated weighted dimensions for career, client and project tracks, showing unknowns and evidence gaps.  
    **Verify** — `tests/unit/qualification.test.ts` using design scenarios I13.1, I13.2, I13.3, I13.4, I13.5, I13.6, I13.7, U38.1, U38.2, U38.3, U38.4, U38.5.  
    **Requirements** — REQ-13.1, REQ-13.2, REQ-13.3, REQ-13.4, REQ-13.5, REQ-13.6, REQ-13.7, REQ-38.1, REQ-38.2, REQ-38.3, REQ-38.4, REQ-38.5. Design sections 3–9 and 11.

  - [x] 4.9 Merge cross-provider observations

    **Code** — `src/modules/opportunities`, `src/modules/sources`. Deduplicate canonical records across providers while retaining source evidence, freshness and multi-track assessments.  
    **Verify** — `tests/integration/cross-source.test.ts` using design scenarios I11.1, I11.2, I11.3, I11.4, I11.5, I12.1, I12.2, I12.3, I12.4, E15.1, E15.2, E15.3, E15.4, E15.5, E16.1, E16.2, E16.3, E16.4.  
    **Requirements** — REQ-11.1, REQ-11.2, REQ-11.3, REQ-11.4, REQ-11.5, REQ-12.1, REQ-12.2, REQ-12.3, REQ-12.4, REQ-15.1, REQ-15.2, REQ-15.3, REQ-15.4, REQ-15.5, REQ-16.1, REQ-16.2, REQ-16.3, REQ-16.4. Design sections 3–9 and 11.

  - [x] 4.10 Connect multi-track Radar filters

    **Code** — `src/components/radar`, `src/app/(workspace)/career`, `src/app/(workspace)/clients`, `src/app/(workspace)/projects`. Wire track views, explanations, filtering, priority and recovery to persisted assessments.  
    **Verify** — `tests/e2e/multi-track.spec.ts` using design scenarios E17.1, E17.2, E17.3, E17.4, E17.5, U38.1, U38.2, U38.3, U38.4, U38.5.  
    **Requirements** — REQ-17.1, REQ-17.2, REQ-17.3, REQ-17.4, REQ-17.5, REQ-38.1, REQ-38.2, REQ-38.3, REQ-38.4, REQ-38.5. Design sections 3–9 and 11.

  - [x] 4.11 Record connector contribution lineage

    **Code** — `src/integrations`, `src/modules/discovery`, `src/components/agent`. Persist operation, selection reason, allowance, outcomes and artifact references in run history.  
    **Verify** — `tests/integration/contributions.test.ts` using design scenarios I37.1, I37.2, I46.1, I46.2, I51.3.  
    **Requirements** — REQ-37.1, REQ-37.2, REQ-46.1, REQ-46.2, REQ-51.3. Design sections 3–9 and 11.

- [x] 5. Verified email onboarding and opportunity alerts
  - [x] 5.1 Implement protected verification tokens

    **Code** — `src/modules/notifications`, `src/db`. Store expiring single-use token hashes and rate-limit verification requests.  
    **Verify** — `tests/integration/verification-tokens.test.ts` using design scenarios E28.3, I39.1, I39.2.  
    **Requirements** — REQ-28.3, REQ-39.1, REQ-39.2. Design sections 3–9 and 11.

  - [x] 5.2 Connect Resend verification delivery

    **Code** — `src/integrations/resend`, `src/modules/resend`. Use the approved Fly sending route with domain-restricted credentials and persist verification message state.  
    **Verify** — `tests/integration/resend-verification.test.ts` using design scenarios E28.2, I30.1, E31.5.  
    **Requirements** — REQ-28.2, REQ-30.1, REQ-31.5. Design sections 3–9 and 11.

  - [x] 5.3 Connect optional email onboarding

    **Code** — `src/components/notifications`, `src/app/api/notifications`. Add address verification, explicit consent, independent tracks, cadence and time zone; reverify changed addresses.  
    **Verify** — `tests/e2e/email-onboarding.spec.ts` using design scenarios E28.1, E28.2, E28.3, E28.4, E28.5, E28.6.  
    **Requirements** — REQ-28.1, REQ-28.2, REQ-28.3, REQ-28.4, REQ-28.5, REQ-28.6. Design sections 3–9 and 11.

  - [x] 5.4 Evaluate alert eligibility

    **Code** — `src/modules/notifications/eligibility.ts`. Recheck active tracks, fit, exclusions, availability, consent and suppression; merge multi-track matches and unchanged repeats.  
    **Verify** — `tests/unit/alert-eligibility.test.ts` using design scenarios I29.1, I29.2, I29.3, I29.4, I29.5, I29.6, I29.7, I39.4, I39.6.  
    **Requirements** — REQ-29.1, REQ-29.2, REQ-29.3, REQ-29.4, REQ-29.5, REQ-29.6, REQ-29.7, REQ-39.4, REQ-39.6. Design sections 3–9 and 11.

  - [x] 5.5 Persist immediate and digest outbox

    **Code** — `src/modules/notifications`, `src/jobs`, `src/db`. Queue deduplicated eligible alerts and time-zone-aware digests, skipping empty digests and rendering authenticated links.  
    **Verify** — `tests/integration/outbox.test.ts` using design scenarios I29.1, I29.2, I29.3, I29.4, I29.5, I29.6, I29.7, I30.2, I39.3, I39.5.  
    **Requirements** — REQ-29.1, REQ-29.2, REQ-29.3, REQ-29.4, REQ-29.5, REQ-29.6, REQ-29.7, REQ-30.2, REQ-39.3, REQ-39.5. Design sections 3–9 and 11.

  - [x] 5.6 Implement bounded Resend dispatch

    **Code** — `src/modules/resend`, `src/jobs`. Reuse identical payload and idempotency key within the provider window, back off on transient failures and pause uncertain expired sends.  
    **Verify** — `tests/integration/resend-dispatch.test.ts` using design scenarios I30.1, I30.2, I30.3, I30.4, I30.8.  
    **Requirements** — REQ-30.1, REQ-30.2, REQ-30.3, REQ-30.4, REQ-30.8. Design sections 3–9 and 11.

  - [x] 5.7 Verify delivery webhooks

    **Code** — `src/app/api/webhooks/resend`, `src/modules/resend`. Verify signatures on raw bodies, deduplicate events, preserve advanced states and suppress bounces or complaints.  
    **Verify** — `tests/integration/resend-webhook.test.ts` using design scenarios I30.5, I30.6, I30.7, I30.9, I39.9.  
    **Requirements** — REQ-30.5, REQ-30.6, REQ-30.7, REQ-30.9, REQ-39.9. Design sections 3–9 and 11.

  - [x] 5.8 Add unsubscribe and preference controls

    **Code** — `src/app/unsubscribe`, `src/modules/notifications`, `src/components/notifications`. Use revocable opaque tokens, cancel pending alerts on opt-out and retain in-app access.  
    **Verify** — `tests/e2e/unsubscribe.spec.ts` using design scenarios E31.1, E31.2, E31.3, E31.4, E31.5, I39.7, I39.8.  
    **Requirements** — REQ-31.1, REQ-31.2, REQ-31.3, REQ-31.4, REQ-31.5, REQ-39.7, REQ-39.8. Design sections 3–9 and 11.

  - [x] 5.9 Connect delivery status and test email

    **Code** — `src/components/notifications`, `src/app/api/notifications`. Show honest delivery states and allow explicit quota-limited test sends to the verified address only.  
    **Verify** — `tests/integration/notification-controls.test.ts` using design scenarios I30.9, E31.6.  
    **Requirements** — REQ-30.9, REQ-31.6. Design sections 3–9 and 11.

- [x] 6. Box-backed preparation and saved documents
  - [x] 6.1 Select opportunity evidence packets

    **Code** — `src/modules/preparation`, `src/modules/evidence`. Rank confirmed claims and Box versions per opportunity, explain relevance and gaps, persist edits and reevaluate reuse.  
    **Verify** — `tests/integration/packets.test.ts` using design scenarios I18.1, I18.2, I18.3, E44.1, E44.2, E44.3, E44.4, E44.5, E44.6.  
    **Requirements** — REQ-18.1, REQ-18.2, REQ-18.3, REQ-44.1, REQ-44.2, REQ-44.3, REQ-44.4, REQ-44.5, REQ-44.6. Design sections 3–9 and 11.

  - [x] 6.2 Trace claims to source versions

    **Code** — `src/modules/evidence/lineage`, `src/modules/qualification`. Link explanations to evidence and requirements; flag changed files, conflicts and affected drafts after corrections.  
    **Verify** — `tests/integration/lineage.test.ts` using design scenarios I43.1, I43.2, I43.3, I43.4, I43.5, I43.6.  
    **Requirements** — REQ-43.1, REQ-43.2, REQ-43.3, REQ-43.4, REQ-43.5, REQ-43.6. Design sections 3–9 and 11.

  - [x] 6.3 Generate grounded career documents

    **Code** — `src/modules/preparation/career`, `src/integrations/gemini`. Produce tailored resume, cover letter and referenced answers from confirmed facts with missing-evidence warnings.  
    **Verify** — `tests/integration/career-preparation.test.ts` using design scenarios E19.1, E19.2, E19.3, E19.4.  
    **Requirements** — REQ-19.1, REQ-19.2, REQ-19.3, REQ-19.4. Design sections 3–9 and 11.

  - [x] 6.4 Generate sourced client preparation

    **Code** — `src/modules/preparation/client`. Draft a sourced brief, personal outreach, meeting questions, follow-ups and proposals using confirmed terms.  
    **Verify** — `tests/integration/client-preparation.test.ts` using design scenarios E20.1, E20.2, E20.3, E20.4.  
    **Requirements** — REQ-20.1, REQ-20.2, REQ-20.3, REQ-20.4. Design sections 3–9 and 11.

  - [x] 6.5 Generate project proposals

    **Code** — `src/modules/preparation/project`. Draft approach, milestones, questions and labeled estimates from known rates; require review of commitments.  
    **Verify** — `tests/integration/project-preparation.test.ts` using design scenarios E21.1, E21.2, E21.3, E21.4.  
    **Requirements** — REQ-21.1, REQ-21.2, REQ-21.3, REQ-21.4. Design sections 3–9 and 11.

  - [x] 6.6 Version and review generated documents

    **Code** — `src/modules/documents`, `src/components/preparation`. Persist editable revisions, template and evidence references, review status and export bytes.  
    **Verify** — `tests/integration/document-revisions.test.ts` using design scenarios I18.2, I18.3, I18.4, I18.5.  
    **Requirements** — REQ-18.2, REQ-18.3, REQ-18.4, REQ-18.5. Design sections 3–9 and 11.

  - [x] 6.7 Save and reconcile Box documents

    **Code** — `src/modules/documents/box`, `src/integrations/box`. Upload approved new files or deliberate versions to allowed folders, reconcile uncertain writes and retrieve saved versions.  
    **Verify** — `tests/integration/box-upload.test.ts` using design scenarios I22.1, I22.2, I22.3, I22.4, I22.5, I45.1, I45.2, I45.3, I45.4, I45.5, I45.6.  
    **Requirements** — REQ-22.1, REQ-22.2, REQ-22.3, REQ-22.4, REQ-22.5, REQ-45.1, REQ-45.2, REQ-45.3, REQ-45.4, REQ-45.5, REQ-45.6. Design sections 3–9 and 11.

  - [x] 6.8 Persist opportunity-specific packet documents

    **Code** — `src/modules/preparation`, `src/modules/documents`. Save approved packet references and versions to Box without changing originals or sharing permissions; redact shareable exports.  
    **Verify** — `tests/integration/packet-export.test.ts` using design scenarios E44.4, I45.5, I45.6, I46.3, I46.4, I46.5.  
    **Requirements** — REQ-44.4, REQ-45.5, REQ-45.6, REQ-46.3, REQ-46.4, REQ-46.5. Design sections 3–9 and 11.

  - [x] 6.9 Enforce approval of exact external actions

    **Code** — `src/modules/approvals`, `src/db`. Hash and show payload and destination, invalidate changed approvals and record user-confirmed external actions separately from alert consent.  
    **Verify** — `tests/integration/approvals.test.ts` using design scenarios I23.1, I23.2, I23.3, I23.4, I23.5.  
    **Requirements** — REQ-23.1, REQ-23.2, REQ-23.3, REQ-23.4, REQ-23.5. Design sections 3–9 and 11.

  - [x] 6.10 Connect Preparation Studio

    **Code** — `src/app/(workspace)/preparation`, `src/components/preparation`. Wire packet selection, draft editing, review, approval, export and Box save/reopen with recoverable errors.  
    **Verify** — `tests/e2e/preparation.spec.ts` using design scenarios I18.1, I18.2, I18.3, I18.4, I18.5, I22.1, I22.2, I22.3, I22.4, I22.5, I23.1, I23.2, I23.3, I23.4, I23.5, I45.1, I45.2, I45.3, I45.4, I45.5, I45.6.  
    **Requirements** — REQ-18.1, REQ-18.2, REQ-18.3, REQ-18.4, REQ-18.5, REQ-22.1, REQ-22.2, REQ-22.3, REQ-22.4, REQ-22.5, REQ-23.1, REQ-23.2, REQ-23.3, REQ-23.4, REQ-23.5, REQ-45.1, REQ-45.2, REQ-45.3, REQ-45.4, REQ-45.5, REQ-45.6. Design sections 3–9 and 11.

- [x] 7. Pipelines and follow-through
  - [x] 7.1 Implement track-specific transitions

    **Code** — `src/modules/pipelines`, `src/db`. Validate career, client and project stages, require confirmation for contact or submission, and write timeline events.  
    **Verify** — `tests/integration/pipelines.test.ts` using design scenarios I24.1, I24.2, I24.3, I24.4, I24.5.  
    **Requirements** — REQ-24.1, REQ-24.2, REQ-24.3, REQ-24.4, REQ-24.5. Design sections 3–9 and 11.

  - [x] 7.2 Persist activities and notes

    **Code** — `src/modules/followups`, `src/modules/pipelines`. Record timestamped discoveries, drafts, approvals, replies, meetings and outcomes with source attribution.  
    **Verify** — `tests/integration/activities.test.ts` using design scenarios I25.1, E40.5.  
    **Requirements** — REQ-25.1, REQ-40.5. Design sections 3–9 and 11.

  - [x] 7.3 Implement follow-up scheduling

    **Code** — `src/modules/followups`, `src/jobs`. Store due times, suggest timing from interactions and deadlines, and suppress reminders for do-not-contact contacts.  
    **Verify** — `tests/integration/followups.test.ts` using design scenarios I25.2, I25.3, I25.4, E40.4.  
    **Requirements** — REQ-25.2, REQ-25.3, REQ-25.4, REQ-40.4. Design sections 3–9 and 11.

  - [x] 7.4 Connect pipeline and reminders

    **Code** — `src/components/pipeline`, `src/app/(workspace)/pipeline`. Wire stage changes, notes, due reminders and outcome recording; distinguish prepared, sent and delivered states.  
    **Verify** — `tests/e2e/pipeline.spec.ts` using design scenarios I24.1, I24.2, I24.3, I24.4, I24.5, I25.1, I25.2, I25.3, I25.4, I25.5, E40.4, E40.5.  
    **Requirements** — REQ-24.1, REQ-24.2, REQ-24.3, REQ-24.4, REQ-24.5, REQ-25.1, REQ-25.2, REQ-25.3, REQ-25.4, REQ-25.5, REQ-40.4, REQ-40.5. Design sections 3–9 and 11.

- [x] 8. Persistent agent control and Fly scheduling
  - [x] 8.1 Register authorized agent tools

    **Code** — `src/agent/tools`, `src/agent/policies`. Validate typed inputs and outputs, enforce permissions outside the model and treat retrieved instructions as untrusted data.  
    **Verify** — `tests/unit/agent-tools.test.ts` using design scenarios I26.2, I26.6.  
    **Requirements** — REQ-26.2, REQ-26.6. Design sections 3–9 and 11.

  - [x] 8.2 Connect structured agent plans

    **Code** — `src/agent/planner`, `src/components/agent`, `src/app/api/agent`. Translate natural-language requests into reviewable track-specific plans with current workspace context.  
    **Verify** — `tests/integration/agent-plans.test.ts` using design scenarios I26.1, E32.5.  
    **Requirements** — REQ-26.1, REQ-32.5. Design sections 3–9 and 11.

  - [x] 8.3 Implement durable worker leases and checkpoints

    **Code** — `src/agent/runtime`, `src/jobs`, `src/db`. Claim jobs transactionally, checkpoint steps, enforce step/time/tool/credit limits and resume without repeating completed effects.  
    **Verify** — `tests/integration/worker-recovery.test.ts` using design scenarios I26.4, I27.3, I27.4.  
    **Requirements** — REQ-26.4, REQ-27.3, REQ-27.4. Design sections 3–9 and 11.

  - [x] 8.4 Record redacted tool activity

    **Code** — `src/agent/runtime`, `src/components/agent`. Persist names, durations, status, usage, sources, file references and errors; expose activity and safe retry controls.  
    **Verify** — `tests/integration/agent-activity.test.ts` using design scenarios I26.3, I26.5, I36.4.  
    **Requirements** — REQ-26.3, REQ-26.5, REQ-36.4. Design sections 3–9 and 11.

  - [x] 8.5 Add pause and failure recovery

    **Code** — `src/agent/runtime`, `src/app/api/agent`. Prevent new steps while paused and preserve the last checkpoint on source or model failures.  
    **Verify** — `tests/integration/agent-control.test.ts` using design scenarios E40.2, E40.3, I27.5.  
    **Requirements** — REQ-40.2, REQ-40.3, REQ-27.5. Design sections 3–9 and 11.

  - [x] 8.6 Integrate Fly Automation scheduling

    **Code** — `src/jobs`, `src/integrations/fly`, `src/modules/settings`. Persist time zone and recurrence, reconcile platform automation through supported operations and surface failures.  
    **Verify** — `tests/integration/schedule.test.ts` using design scenarios I27.1, I27.2, I27.6.  
    **Requirements** — REQ-27.1, REQ-27.2, REQ-27.6. Design sections 3–9 and 11.

  - [x] 8.7 Verify scheduled command and durable restart

    **Code** — `src/jobs`, `src/agent/runtime`, `src/integrations/fly`. Use the same bounded discovery command for scheduled wakes and record real run evidence or an explicit empty result.  
    **Verify** — `tests/integration/scheduled-recovery.test.ts` using design scenarios I36.6, I27.1, I27.2, I27.3, I27.4, I27.5, I27.6, I26.4.  
    **Requirements** — REQ-36.6, REQ-27.1, REQ-27.2, REQ-27.3, REQ-27.4, REQ-27.5, REQ-27.6, REQ-26.4. Design sections 3–9 and 11.

  - [x] 8.8 Connect Agent Activity and controls

    **Code** — `src/app/(workspace)/agent`, `src/components/agent`. Wire plan approval, pause, resume, run inspection and checkpoint recovery into the workspace.  
    **Verify** — `tests/e2e/agent.spec.ts` using design scenarios I26.1, I26.2, I26.3, I26.4, I26.5, I26.6, E40.2, E40.3.  
    **Requirements** — REQ-26.1, REQ-26.2, REQ-26.3, REQ-26.4, REQ-26.5, REQ-26.6, REQ-40.2, REQ-40.3. Design sections 3–9 and 11.

- [x] 9. Growth insights and complete journey regression
  - [x] 9.1 Compute evidence-based growth insights

    **Code** — `src/modules/analytics`. Identify recurring requested skills and evidence gaps with supporting opportunities; label insufficient data.  
    **Verify** — `tests/unit/growth-insights.test.ts` using design scenarios I33.1, I33.2, I33.3, I33.4, I33.5.  
    **Requirements** — REQ-33.1, REQ-33.2, REQ-33.3, REQ-33.4, REQ-33.5. Design sections 3–9 and 11.

  - [x] 9.2 Report confirmed outcomes by source

    **Code** — `src/modules/analytics`, `src/app/api/reports`. Aggregate qualified results and confirmed outcomes by track and source without counting drafts or uploads as wins.  
    **Verify** — `tests/integration/reports.test.ts` using design scenarios I33.3, I33.5.  
    **Requirements** — REQ-33.3, REQ-33.5. Design sections 3–9 and 11.

  - [x] 9.3 Connect overview and navigation

    **Code** — `src/components/shell`, `src/app/(workspace)/overview`. Show tracks, priorities, approvals, deadlines, reminders, schedule and confirmed metrics with honest empty states.  
    **Verify** — `tests/e2e/overview.spec.ts` using design scenarios E32.1, E32.2, E32.3, E32.4, E32.5.  
    **Requirements** — REQ-32.1, REQ-32.2, REQ-32.3, REQ-32.4, REQ-32.5. Design sections 3–9 and 11.

  - [x] 9.4 Export local history and redacted contributions

    **Code** — `src/modules/analytics`, `src/modules/exports`. Export owner history and separate shareable run summaries with verified operations, privacy redaction and clear test labels.  
    **Verify** — `tests/integration/exports.test.ts` using design scenarios I34.3, I37.1, I37.2, I37.3, I37.4, I46.5.  
    **Requirements** — REQ-34.3, REQ-37.1, REQ-37.2, REQ-37.3, REQ-37.4, REQ-46.5. Design sections 3–9 and 11.

  - [x] 9.5 Verify privacy and data lifecycle

    **Code** — `src/lib`, `src/modules/evidence`, `src/modules/sources`. Test secret redaction, temporary cleanup, deselection, public contact minimization and safe URL handling across routes.  
    **Verify** — `tests/integration/privacy.test.ts` using design scenarios I34.1, I34.2, I34.3, I34.4, I34.5, I34.6.  
    **Requirements** — REQ-34.1, REQ-34.2, REQ-34.3, REQ-34.4, REQ-34.5, REQ-34.6. Design sections 3–9 and 11.

  - [x] 9.6 Verify accessible responsive workflows

    **Code** — `src/components`, `src/app`. Add keyboard, focus, labels, progress, recovery, contrast and responsive checks to primary workflows.  
    **Verify** — `tests/e2e/accessibility.spec.ts` using design scenarios E35.1, E35.2, E35.3, E35.4, E35.5.  
    **Requirements** — REQ-35.1, REQ-35.2, REQ-35.3, REQ-35.4, REQ-35.5. Design sections 3–9 and 11.

  - [x] 9.7 Run automated full-journey regression

    **Code** — `tests/e2e`, `tests/integration`. Cover onboarding, evidence, discovery, notification consent, preparation, confirmed outcomes and restart recovery with isolated fixtures and gated connector checks.  
    **Verify** — `tests/e2e/full-journey.spec.ts` using design scenarios I01.1, I01.2, I01.3, I01.4, I01.5, I03.1, I03.2, I03.3, I03.4, I03.5, I05.1, I05.2, I05.3, I05.4, I05.5, I05.6, I05.7, E17.1, E17.2, E17.3, E17.4, E17.5, I23.1, I23.2, I23.3, I23.4, I23.5, I24.1, I24.2, I24.3, I24.4, I24.5, E28.1, E28.2, E28.3, E28.4, E28.5, E28.6, I29.1, I29.2, I29.3, I29.4, I29.5, I29.6, I29.7, I30.1, I30.2, I30.3, I30.4, I30.5, I30.6, I30.7, I30.8, I30.9, I39.1, I39.2, I39.3, I39.4, I39.5, I39.6, I39.7, I39.8, I39.9, I36.6.  
    **Requirements** — REQ-01.1, REQ-01.2, REQ-01.3, REQ-01.4, REQ-01.5, REQ-03.1, REQ-03.2, REQ-03.3, REQ-03.4, REQ-03.5, REQ-05.1, REQ-05.2, REQ-05.3, REQ-05.4, REQ-05.5, REQ-05.6, REQ-05.7, REQ-17.1, REQ-17.2, REQ-17.3, REQ-17.4, REQ-17.5, REQ-23.1, REQ-23.2, REQ-23.3, REQ-23.4, REQ-23.5, REQ-24.1, REQ-24.2, REQ-24.3, REQ-24.4, REQ-24.5, REQ-28.1, REQ-28.2, REQ-28.3, REQ-28.4, REQ-28.5, REQ-28.6, REQ-29.1, REQ-29.2, REQ-29.3, REQ-29.4, REQ-29.5, REQ-29.6, REQ-29.7, REQ-30.1, REQ-30.2, REQ-30.3, REQ-30.4, REQ-30.5, REQ-30.6, REQ-30.7, REQ-30.8, REQ-30.9, REQ-39.1, REQ-39.2, REQ-39.3, REQ-39.4, REQ-39.5, REQ-39.6, REQ-39.7, REQ-39.8, REQ-39.9, REQ-36.6. Design sections 3–9 and 11.

## Coverage index

Each row lists the tasks that implement or verify the corresponding requirement group. The individual criteria appear on the tasks above.

| Requirement | Tasks |
| --- | --- |
| REQ-01 | 1.4, 1.5, 9.7 |
| REQ-02 | 1.8, 1.9, 1.11 |
| REQ-03 | 1.10, 1.11, 9.7 |
| REQ-04 | 2.2, 2.3, 2.8 |
| REQ-05 | 2.4, 2.5, 2.6, 2.7, 2.8, 9.7 |
| REQ-06 | 2.7 |
| REQ-07 | 1.7, 2.1 |
| REQ-08 | 3.3, 3.4, 3.5, 3.12, 4.1, 4.3 |
| REQ-09 | 4.2, 4.6 |
| REQ-10 | 3.1 |
| REQ-11 | 3.5, 3.9, 4.9 |
| REQ-12 | 3.9, 4.9 |
| REQ-13 | 4.8 |
| REQ-14 | 3.4, 3.10 |
| REQ-15 | 4.6, 4.9 |
| REQ-16 | 4.7, 4.9 |
| REQ-17 | 3.10, 3.12, 4.10, 9.7 |
| REQ-18 | 6.1, 6.6, 6.10 |
| REQ-19 | 6.3 |
| REQ-20 | 6.4 |
| REQ-21 | 6.5 |
| REQ-22 | 6.7, 6.10 |
| REQ-23 | 6.9, 6.10, 9.7 |
| REQ-24 | 7.1, 7.4, 9.7 |
| REQ-25 | 7.2, 7.3, 7.4 |
| REQ-26 | 8.1, 8.2, 8.3, 8.4, 8.7, 8.8 |
| REQ-27 | 3.11, 8.3, 8.5, 8.6, 8.7 |
| REQ-28 | 5.1, 5.2, 5.3, 9.7 |
| REQ-29 | 5.4, 5.5, 9.7 |
| REQ-30 | 5.2, 5.5, 5.6, 5.7, 5.9, 9.7 |
| REQ-31 | 5.2, 5.8, 5.9 |
| REQ-32 | 8.2, 9.3 |
| REQ-33 | 9.1, 9.2 |
| REQ-34 | 1.6, 2.4, 3.3, 9.4, 9.5 |
| REQ-35 | 9.6 |
| REQ-36 | 1.1, 1.2, 1.3, 1.6, 8.4, 8.7, 9.7 |
| REQ-37 | 4.11, 9.4 |
| REQ-38 | 3.10, 4.8, 4.10 |
| REQ-39 | 5.1, 5.4, 5.5, 5.7, 5.8, 9.7 |
| REQ-40 | 1.11, 7.2, 7.3, 7.4, 8.5, 8.8 |
| REQ-41 | 4.1, 4.2, 4.3, 4.5 |
| REQ-42 | 3.2, 4.3, 4.5 |
| REQ-43 | 6.2 |
| REQ-44 | 6.1, 6.8 |
| REQ-45 | 6.7, 6.8, 6.10 |
| REQ-46 | 4.11, 6.8, 9.4 |
| REQ-47 | 3.6 |
| REQ-48 | 3.7 |
| REQ-49 | 4.4 |
| REQ-50 | 3.1, 3.2, 4.5 |
| REQ-51 | 3.8, 4.11 |

## Review status

All tasks are pending. No product code or live connector operation has been verified during planning. Confirm free-tier eligibility and actual gateway capabilities before any authorized live checks. Review this plan before requesting execution of a numbered task.

