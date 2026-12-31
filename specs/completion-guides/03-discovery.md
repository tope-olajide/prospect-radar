> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Slice 3 — Real Career discovery and Radar

**Goal** — The owner starts a scan and sees persisted, source-backed Career results or an honest empty or partial outcome. A restart does not lose the run.

**Dependencies** — Slices 1 and 2 provide the owner, confirmed facts, gateway and durable database. Implement the minimum shared worker needed for Box jobs in slice 2 and extend it here.

<a id="task-3-1"></a>

### 3.1 Protect public retrieval

**Edit** — `src/lib/safe-http.ts`, `src/modules/sources`. Validate schemes, DNS and IP destinations on every redirect and connection. Bound streaming bytes and time, block private networks and honor source restrictions.  
**Requirements** — REQ-08, REQ-34.  
**Run** — `npm test -- tests/unit/safe-http.test.ts`. The test file is a target path and may need to be created.

1. Inspect src/lib/safe-http.ts. Make validation mandatory inside the fetch path, including every redirect.
2. Permit only approved HTTP schemes and source hosts. Resolve all addresses and reject loopback, private, link-local, reserved and IPv4-mapped private IPv6 destinations.
3. Prevent DNS rebinding by binding the validated address to the actual connection while preserving the TLS hostname. Revalidate each redirect and cap redirect count.
4. Stream the response with byte and time limits. Abort when exceeded. Do not forward credentials to another origin.
5. Test blocked IPv4 and IPv6, mixed DNS answers, redirect to a private address, timeout and oversized stream with a controlled transport.

**Pass** — No prohibited destination is contacted. A blocked fetch is not retried through another provider.

<a id="task-3-2"></a>

### 3.2 Implement free-first budgets

**Edit** — `src/integrations/usage`, `src/modules/discovery/settings.ts`, `src/db`. Persist provider eligibility, billing units, expiry and monthly/run limits. Reserve atomically, reconcile actual usage and pause unknown costly outcomes.  
**Requirements** — REQ-10, REQ-42, REQ-50.  
**Run** — `npm test -- tests/integration/usage.test.ts`. The test file is a target path and may need to be created.

1. Extend usage_ledger with provider, account scope, operation, unit type, reservation key, run ID, status and estimated or actual usage.
2. In a short SQLite transaction, check run and account limits and reserve the maximum cost before each request, including probes and retries.
3. Reconcile reported usage after the request. Keep an unknown timeout reserved until reconciled. Track requests, pages, tokens and credits separately.
4. Persist free-only eligibility, expiry, renewal and safety reserve. Disable unattended use when a hard no-spend policy cannot be established.
5. Cache by provider, operation, normalized query, parameters and policy revision. Reuse fresh results without another call.
6. Test concurrent reservations against the last available unit, expired trials, unknown outcomes and cache hits.

**Pass** — Two concurrent requests cannot both consume the same remaining allowance.

<a id="task-3-3"></a>

### 3.3 Connect provider settings

**Edit** — `src/app/workspace/settings`, `src/components/settings`, `src/app/api/connectors`. Show actual capability and readiness, allowance or unknown, priority and disabled reasons. Require verified free-only eligibility before unattended work.  
**Requirements** — REQ-07, REQ-42, REQ-50.  
**Run** — `npm run test:e2e -- tests/e2e/provider-settings.spec.ts`. The test file is a target path and may need to be created.

1. Implement GET /api/integrations and PUT /api/integrations/:provider/policy with owner authorization.
2. Return supported operations, connection state, last check, free policy, limits and balance provenance. Never return credentials or raw gateway URLs.
3. Render provider cards with enabled state, priority, budget units, expiry and setup guidance. Show unknown balance explicitly.
4. Save settings with validation. Paid overages remain disabled by default. A provider without verified eligibility cannot run unattended.
5. Test reload, invalid limits and disabled providers in the browser.

**Pass** — A changed limit affects the next reservation and the displayed state matches persisted policy.

<a id="task-3-4"></a>

### 3.4 Replace synthetic search adapters

**Edit** — `src/integrations/exa`, `src/integrations/serpapi`, `src/integrations/job-boards`. Use supported Fly routes for Exa search/contents and SerpApi Google Jobs. Fetch permitted structured boards where no connector exists. Redact credentials and retain source links.  
**Requirements** — REQ-14, REQ-47, REQ-48, REQ-51.  
**Run** — `npm test -- tests/integration/search-providers.test.ts`. The test file is a target path and may need to be created.

1. Replace the factories in src/integrations/exa and serpapi. Resolve the actual approved Fly operation and call it through the shared transport.
2. Map Exa search results into source observations with URL, title, excerpt and observedAt. Request contents only for a shortlisted uncached result with budget.
3. For SerpApi use the approved Google Jobs search route. Map employer, role, location and application links. Check the hourly and monthly allowance before each page.
4. Fetch permitted Greenhouse or Lever board records for known board identifiers when a suitable connector is unavailable. Prefer structured board data when it answers the query.
5. Validate provider responses. Redact injected query credentials and never log the full gateway URL.
6. Test success, 401, 429, invalid JSON, empty results, pagination and budget exhaustion using isolated HTTP fixtures.

**Pass** — A real adapter cannot return example URLs or generated placeholder records. Unverified live access is clearly reported.

<a id="task-3-5"></a>

### 3.5 Plan and execute a real scan

**Edit** — `src/modules/discovery`, `src/jobs/worker.ts`, `src/app/api/scans`, `src/db`. Build queries from confirmed facts and active preferences. Persist jobs and expiring leases, execute the chosen source and checkpoint results.  
**Requirements** — REQ-08, REQ-27, REQ-40.  
**Run** — `npm test -- tests/integration/scan-worker.test.ts`. The test file is a target path and may need to be created.

1. Add POST /api/runs or connect the existing scan route to the same run service. Accept track IDs and bounded limits. Resolve owner and active tracks on the server.
2. Build queries from confirmed facts and each track's saved preferences. Reject paused tracks and never invent a default profession.
3. Insert a run and deduplicated job in one transaction. Return 202 and runId only after the commit.
4. Claim jobs with an expiring SQLite lease. Execute the selected provider, persist results and checkpoint each step. Release or renew the lease safely.
5. Implement GET /api/runs/:id for progress and partial errors. A restarted worker resumes unfinished work without repeating completed effects.
6. Test queue persistence, a crash after a checkpoint, an empty source and another workspace's run ID.

**Pass** — The browser can close after enqueue and later retrieve the same run and results.

<a id="task-3-6"></a>

### 3.6 Normalize and verify results

**Edit** — `src/modules/opportunities`, `src/modules/sources`, `src/db`. Store canonical identities, source observations, dates and availability. Merge duplicates while preserving notes and evidence; mark unknown freshness.  
**Requirements** — REQ-11, REQ-12.  
**Run** — `npm test -- tests/integration/normalize.test.ts`. The test file is a target path and may need to be created.

1. Replace the unconditional insert in upsertOpportunity with a transaction that resolves canonical URL or provider-namespaced external ID.
2. Normalize known tracking parameters without removing identifiers. Compare company, title, location and description for uncertain matches. Flag ambiguity for review.
3. Store source observations separately, including publication date only when provided, observed time, verification time and primary-source status.
4. Merge observations without deleting notes, activities or track assessments. Mark closed listings unavailable and temporary verification failures unknown.
5. Test duplicate URLs, different jobs at one company, a closed listing and a failed verification.

**Pass** — Repeating the same scan updates one opportunity and keeps both source observations.

<a id="task-3-7"></a>

### 3.7 Assess Career results

**Edit** — `src/modules/qualification`, `src/modules/opportunities`. Separate mandatory eligibility from weighted fit. Persist 0–100 explanations, unknown dimensions, priorities and source-backed compensation and application links.  
**Requirements** — REQ-13, REQ-14, REQ-38.  
**Run** — `npm test -- tests/unit/qualification.test.ts`. The test file is a target path and may need to be created.

1. Define Career dimensions for skills, seniority and experience, eligibility, evidence, work preferences, compensation and freshness.
2. Validate nonnegative weights with a nonzero total. Follow the design score formula using all configured weights in the denominator. Calculate coverage separately.
3. A failed mandatory requirement sets Disqualified. Unknown mandatory eligibility sets Review. Apply the configured priority thresholds only after these gates.
4. Persist dimension values, evidence references, unknowns and next action. Allow owner corrections and recalculate on preference change.
5. Test a fully supported role, unknown compensation, failed eligibility, invalid weights and a correction.

**Pass** — The explanation reproduces the displayed score and never treats missing evidence as a verified match.

<a id="task-3-8"></a>

### 3.8 Connect the visual Radar

**Edit** — `src/app/workspace/radar`, `src/components/radar`, `src/app/api/opportunities`. Render real results, filters, detail, save and dismiss actions, progress and empty states. Add a scan visualization driven by persisted events and a text equivalent.  
**Requirements** — REQ-17, REQ-35.  
**Run** — `npm run test:e2e -- tests/e2e/career-radar.spec.ts`. The test file is a target path and may need to be created.

1. Implement GET /api/opportunities and GET /api/opportunities/:id with workspace-scoped pagination and filters.
2. Render type, title, organization, location, dates, source, score, uncertainty and next action. Add detail with source evidence, requirements and timeline.
3. Add save and dismiss mutations through PATCH /api/opportunities/:id with expectedVersion. Show conflicts and refresh safely.
4. Connect Start scan to the run endpoint. Poll while active and stop after a terminal state. Show partial errors and a manual-entry path.
5. Draw the radial visualization from actual run state. Sweep only on a real step event, reveal markers for persisted results and expose an equivalent text status.
6. Test populated, empty, loading and failed scans at desktop and mobile sizes, including reduced motion.

**Pass** — Every visible result is retrievable from the database. No activity animation continues after completion.

<a id="task-3-9"></a>

### 3.9 Connect Overview to current data

**Edit** — `src/app/workspace/overview`, `src/components/overview`. Show active tracks, actual results, priorities and scan action. Display honest empty states and add later metrics when their slices supply data.  
**Requirements** — REQ-32, REQ-35.  
**Run** — `npm run test:e2e -- tests/e2e/overview.spec.ts`. The test file is a target path and may need to be created.

1. Query real active tracks, new results and priority counts for the authenticated workspace.
2. Show a gradient header, the scan action and the Radar visualization from the UI direction. Link result cards to their details.
3. Show setup prompts for an empty workspace. Add later metrics only when their owning slice provides data.
4. Test empty and populated workspaces, scan navigation, keyboard focus and responsive layout.

**Pass** — Overview counts match the same records shown in Radar.

### Slice gate

Run the named discovery, budget, normalization and qualification tests plus Radar and Overview browser tests. Run typecheck and build. Record live provider verification separately from fixture-based tests.
