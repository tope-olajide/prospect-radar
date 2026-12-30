# Slice 4 — Multi-track discovery and provider failover

**Goal** — Career, Client Acquisition and Projects share a workspace while retaining independent preferences, evidence, scores and next actions.

**Dependencies** — Slice 3 provides durable runs, safe retrieval, normalized opportunities and the budget ledger. Extend those paths. Do not create a second disconnected search system.

<a id="task-4-1"></a>

### 4.1 Implement policy-aware routing

**Edit** — `src/modules/discovery/router`, `src/integrations/policies`, `src/db`. Select by operation, source policy, cache, cost and remaining allowance. Respect retry guidance and forbid switching providers to bypass access denial.  
**Requirements** — REQ-08, REQ-41.  
**Run** — `npm test -- tests/integration/routing.test.ts`. The test file is a target path and may need to be created.

1. Extend the router to accept operation, source policy, cache freshness, provider capabilities, budget and preference order.
2. Filter out disabled, unverified, expired, unsupported or over-budget candidates. Rank the remainder by policy and expected cost within the same unit.
3. Persist the selected provider and reason before execution. Reserve its allowance. Reconcile usage afterwards.
4. On a temporary outage or rate limit, respect retry guidance and select an eligible alternative or defer. A source denial blocks attempts to reach the same source through another provider.
5. Test cached results, two eligible providers, an expired trial, a 429 and a denied source.

**Pass** — The run shows why a provider was chosen and why a fallback was allowed or refused.

<a id="task-4-2"></a>

### 4.2 Connect complementary providers

**Edit** — `src/integrations/firecrawl`, `src/integrations/tavily`, `src/integrations/geonode`, `src/integrations/hyperbrowser`. Implement supported search, extraction and mapping operations through Fly. Bound requests and record actual source evidence and usage.  
**Requirements** — REQ-08, REQ-09, REQ-41, REQ-51.  
**Run** — `npm test -- tests/integration/search-extract.test.ts`. The test file is a target path and may need to be created.

1. Replace synthetic factories in Firecrawl, Tavily, Geonode and Hyperbrowser with the shared Fly gateway transport.
2. Confirm each operation against the actual gateway. The design proposes Firecrawl search, scrape and map, Tavily search and extract, Geonode search, extract and map, and Hyperbrowser search and fetch. Disable unsupported operations.
3. Validate request and response shapes, cap result count and duration, and record source URLs and excerpts. Check usage through supported routes when available.
4. Route a documented evidence gap to targeted extraction. Do not enable expensive research, unrestricted crawls or Hyperbrowser sessions by default.
5. Test each adapter against success, malformed data, denial and limit fixtures. Verify that no adapter returns a generated source URL.

**Pass** — Each enabled operation produces a source observation from a validated response or an explicit failure.

<a id="task-4-3"></a>

### 4.3 Connect optional specialists

**Edit** — `src/integrations/linkup`, `src/integrations/browserbase`, `src/integrations/clay`, `src/integrations/parallel`. Implement permitted routes only. Release browser sessions, limit Clay to public business fields and keep unverified paid routes disabled.  
**Requirements** — REQ-49, REQ-50, REQ-51.  
**Run** — `npm test -- tests/integration/optional-connectors.test.ts`. The test file is a target path and may need to be created.

1. Map supported Linkup search/fetch, Browserbase search/fetch, Clay company search and Parallel search/extract to fixed gateway operations.
2. For a permitted Browserbase session, enforce a timeout and release it in a finally path. Keep session URLs secret.
3. Limit Clay output to approved public business fields with source URLs. Avoid contact harvesting and paid enrichment.
4. Bound Parallel modes and result counts. Leave paid tasks, monitor creation and unverified trials disabled. Apply the same free-only gate to every optional provider.
5. Test session cleanup after failure, unsupported operations, restricted fields and exhausted allowances.

**Pass** — Optional providers can be absent without breaking a run. The UI explains why each is disabled.

<a id="task-4-4"></a>

### 4.4 Gate live connector readiness

**Edit** — `src/integrations/validation`, `src/integrations/usage`, `src/app/api/connectors`. Reserve free allowance before a permitted setup probe, record the real operation and usage, and keep unexercised connectors unverified.  
**Requirements** — REQ-10, REQ-42, REQ-50, REQ-51.  
**Run** — `npm test -- tests/integration/connector-validation.test.ts`. The test file is a target path and may need to be created.

1. Store readiness per provider and operation. Distinguish configured, verified, restricted, unavailable and unverified.
2. Require explicit owner authorization for a real probe. Reserve its estimated cost before calling the gateway.
3. For Exa and SerpApi, require a permitted real search result and recorded usage or a clearly documented empty response before marking ready.
4. Store the operation, time, result reference and usage provenance. A fixture or successful factory construction is not a live probe.
5. Test disabled probes and insufficient allowance. Keep an unavailable live environment visible as unverified.

**Pass** — No provider is labelled live-verified solely because a unit test passed.

<a id="task-4-5"></a>

### 4.5 Investigate business signals

**Edit** — `src/modules/sources`, `src/modules/discovery`, `src/modules/opportunities`. Retrieve original announcements and relevant public service or procurement pages. Record verified public contacts and label inferred needs as potential fit.  
**Requirements** — REQ-09, REQ-15.  
**Run** — `npm test -- tests/integration/business-signals.test.ts`. The test file is a target path and may need to be created.

1. Start with a public announcement or procurement notice. Retrieve the original page through a permitted route.
2. For a shortlisted organization, inspect relevant public service, procurement or contact pages within budget. Preserve each source URL and observation time.
3. Distinguish a direct published request from an inferred need. Store a hypothesis as potential fit, with its supporting excerpt.
4. Store a business contact only when publicly listed and relevant. Otherwise display contact unknown.
5. Connect the client detail panel to the signal, service fit, evidence and suggested discovery question.
6. Test a direct request, an inferred need and a page with no contact.

**Pass** — The UI never describes a speculative signal as confirmed buying intent.

<a id="task-4-6"></a>

### 4.6 Discover published projects

**Edit** — `src/modules/discovery`, `src/modules/qualification`, `src/modules/opportunities`. Extract deliverables, eligibility, deadline and submission rules. Label budgets as published, estimated or unknown and close expired bids.  
**Requirements** — REQ-16, REQ-38.  
**Run** — `npm test -- tests/integration/project-discovery.test.ts`. The test file is a target path and may need to be created.

1. Build project queries from active service capabilities, availability, geography and commercial preferences.
2. Extract published deliverables, eligibility, deadline and submission instructions with source references.
3. Store budget provenance as published, estimated or unknown. Keep unknown values unset.
4. Mark a past deadline unavailable for a new bid. Show capacity and scope gaps alongside supporting evidence.
5. Test an expired deadline, unknown budget, missing eligibility and a valid request.

**Pass** — A project detail page shows the published terms and distinguishes an estimate from a stated budget.

<a id="task-4-7"></a>

### 4.7 Connect track-specific scoring

**Edit** — `src/modules/qualification`, `src/app/api/opportunities`. Validate weights and corrections for each track. Persist classification, mandatory gates and dimension contributions with explicit unknowns.  
**Requirements** — REQ-13, REQ-38.  
**Run** — `npm test -- tests/integration/qualification.test.ts`. The test file is a target path and may need to be created.

1. Define dimensions from REQ-38 for each track. Use values from 0 to 1 or null and validated nonnegative weights.
2. Calculate score and coverage using design section 5 boundary rules. A known mandatory failure overrides weighted fit.
3. Persist per-track assessments, evidence references, priority and uncertainty. Do not overwrite a different track's assessment.
4. Add POST /api/opportunities/:id/assessments with expectedVersion. Save corrections and recalculate only the affected assessment.
5. Test all tracks, zero total weight, unknown dimensions and mandatory failure.

**Pass** — Displayed score, coverage and priority can be reproduced from stored dimensions.

<a id="task-4-8"></a>

### 4.8 Connect track views and filters

**Edit** — `src/app/workspace`, `src/components/radar`. Add Career, Client Acquisition and Projects views with track-specific details and filters for dates, score, source, location, compensation and stage.  
**Requirements** — REQ-14, REQ-15, REQ-16, REQ-17, REQ-35.  
**Run** — `npm run test:e2e -- tests/e2e/multi-track.spec.ts`. The test file is a target path and may need to be created.

1. Build Career, Client Acquisition and Projects views using the shared Radar card and detail components.
2. Add filters for track, type, priority, location, compensation, source, dates, deadline, stage and score. Validate query parameters server-side.
3. Show track-specific details. Use violet, cyan and amber badges with text labels and preserve filter state in the URL.
4. Use a responsive detail route on narrow screens. Animate selection briefly and honor reduced motion.
5. Test overlapping opportunities, filters, empty results and keyboard navigation.

**Pass** — One opportunity can appear in multiple tracks without duplicate records or conflicting state.

<a id="task-4-9"></a>

### 4.9 Expose contribution evidence

**Edit** — `src/modules/discovery`, `src/components/agent`, `src/db`. Persist routing reasons, operation, usage and artifact references per run and result. Distinguish verified live operations from test fixtures.  
**Requirements** — REQ-37, REQ-46, REQ-51.  
**Run** — `npm test -- tests/integration/contributions.test.ts`. The test file is a target path and may need to be created.

1. Link every connector operation to its run, source observations and resulting opportunity.
2. Save selection reason, usage unit, estimated or actual amount and outcome.
3. Show source routing and artifact links in Agent Activity. Redact private content in shareable summaries.
4. Test a successful provider, a permitted fallback and an unverified provider. Keep fixture records labelled as tests.

**Pass** — An owner can explain which connector contributed a result and how its usage was accounted for.

### Slice gate

Run routing, provider, signal, project, scoring and contribution tests plus multi-track browser checks. Verify that disabled providers are never called.

### Verification record — 2026-12-30

- `npm run typecheck` passed.
- `npm test` passed: 73 files and 318 tests.
- `npm run build` passed.
- `npm run test:e2e -- tests/e2e/multi-track.spec.ts --timeout=60000` passed: 4 tests.
- `npm run test:e2e -- --timeout=60000` passed: 36 tests.
- Provider adapter coverage uses isolated gateway responses and fixtures. No live provider connection is claimed from these checks; a connector remains unverified until an owner runs an authorized readiness probe.
