# Slice 9 — Growth, reporting and full journey verification

**Goal** — The owner sees evidence-backed insights and confirmed outcomes. The whole application passes meaningful automated and visual checks.

**Dependencies** — Slices 1–8 are connected and individually verified. Reports use real persisted observations and confirmed actions.

<a id="task-9-1"></a>

### 9.1 Compute evidence-backed insights

**Edit** — `src/modules/analytics`, `src/app/api/reports`. Aggregate recurring requested skills from observed opportunities and confirmed outcomes. Link evidence and label insufficient data. Exclude drafts and uploads from wins.  
**Requirements** — REQ-33, REQ-40.  
**Run** — `npm test -- tests/integration/reports.test.ts`. The test file is a target path and may need to be created.

1. Add GET /api/reports with validated date range and optional track. Scope all queries to the session workspace.
2. Count requested skills across observed opportunities. Link each recurring skill to its supporting opportunities and show the sample size.
3. Compare sources and tracks using qualification and confirmed outcome records. Do not count generated documents or Box uploads as wins.
4. Suggest learning or portfolio actions only when repeated evidence gaps support them. Mark insufficient data as preliminary or unavailable.
5. Test no outcomes, repeated requirements, confirmed wins, recorded income with currency and excluded draft events.

**Pass** — Every metric can be traced to stored records. Empty workspaces show no invented numbers.

<a id="task-9-2"></a>

### 9.2 Connect Growth and Overview metrics

**Edit** — `src/app/workspace/overview`, `src/app/workspace/growth`, `src/components/overview`. Show confirmed outcomes, upcoming actions and evidence-linked insights with accessible charts and empty states.  
**Requirements** — REQ-32, REQ-33, REQ-35.  
**Run** — `npm run test:e2e -- tests/e2e/growth.spec.ts`. The test file is a target path and may need to be created.

1. Extend Overview with actual approvals, due follow-ups, deadlines, next schedule and confirmed outcome counts.
2. Add a Growth view with source comparisons, linked skill trends and accessible chart summaries.
3. Show loading, empty and error states. Link each count to its filtered list or relevant detail.
4. Test a confirmed outcome, a dismissed reminder and an empty date range. Check desktop and mobile layout.

**Pass** — Recording an outcome updates the report and Overview after reload.

<a id="task-9-3"></a>

### 9.3 Export safe history and contributions

**Edit** — `src/modules/exports`, `src/app/api/exports`. Provide owner-scoped local history and separate redacted shareable summaries. Include verified operations and explicitly label test or unverified activity.  
**Requirements** — REQ-34, REQ-37, REQ-46.  
**Run** — `npm test -- tests/integration/exports.test.ts`. The test file is a target path and may need to be created.

1. Add GET /api/export with an owner-scoped date range. Return local history only to the authenticated owner.
2. Build a separate shareable contribution summary containing provider, operation, outcome and verified artifact references.
3. Strip credentials, private document text, email addresses and private Box links from shareable output. Include private links only after explicit selection where supported.
4. Label live-verified, fixture and unverified operations separately. Never promote fixture results to live evidence.
5. Test nested secrets, signed URLs, another workspace's records and a verified versus unverified contribution.

**Pass** — The shareable export explains connector use without exposing private content.

<a id="task-9-4"></a>

### 9.4 Verify the full visual experience

**Edit** — `src/components`, `src/app/globals.css`, `tests/e2e`. Check all screens against the visual direction. Capture deterministic desktop, tablet and mobile baselines for populated, loading, error and empty states.  
**Requirements** — REQ-35.  
**Run** — `npm run test:e2e -- tests/e2e/accessibility.spec.ts`. The test file is a target path and may need to be created.

1. Create deterministic browser fixtures for empty, populated, loading, error and permission-denied states.
2. Capture each primary screen at 1440×900, 768×1024 and 390×844. Use the UI guide for layout and motion expectations.
3. Run axe and keyboard checks on the shell, forms, dialogs, Radar, Studio and pipeline. Check focus restoration and accessible names.
4. Capture stable screenshots after motion settles. Review visual differences before updating baselines.
5. Verify reduced motion, contrast, overflow and real-state progress indicators.

**Pass** — No critical accessibility violations in tested flows. Screenshots show intentional responsive layouts and no fake activity.

<a id="task-9-5"></a>

### 9.5 Verify performance and motion behavior

**Edit** — `src/components/ui`, `tests/e2e`. Measure layout shifts and interaction responsiveness in a controlled browser run. Limit decorative animation and ensure scan effects follow real events.  
**Requirements** — REQ-35.  
**Run** — `npm run test:e2e -- tests/e2e/motion-performance.spec.ts`. The test file is a target path and may need to be created.

1. Measure layout shift in a controlled browser run and target CLS at or below 0.1. Record browser, fixture and conditions.
2. Check that repeated polling does not replay entry animations or shift the page.
3. Verify scan sweeps stop at terminal states and reduced-motion mode removes movement.
4. Test interaction responsiveness with a populated Radar and pipeline. Investigate long tasks caused by charts or transitions.

**Pass** — Motion remains responsive and does not conceal content or state changes.

<a id="task-9-6"></a>

### 9.6 Run full journey regression

**Edit** — `tests/e2e/full-journey.spec.ts`, `tests/integration`, `package.json`. Replace smoke tests with a connected onboarding-to-outcome journey using isolated fixtures. Remove unconditional assertions and run typecheck, tests and production build.  
**Requirements** — REQ-01, REQ-05, REQ-17, REQ-23, REQ-24, REQ-26, REQ-28, REQ-30, REQ-33, REQ-36.  
**Run** — `npm run test:e2e -- tests/e2e/full-journey.spec.ts`. The test file is a target path and may need to be created.

1. Replace smoke assertions with a browser journey using isolated connector fixtures and a temporary database.
2. Sign in, confirm a fact, activate two tracks, select Box evidence and index it.
3. Run discovery, inspect source evidence and save a result. Verify eligible email consent and outbox state.
4. Prepare a packet, edit and approve a revision, save to Box, then record a confirmed external action and outcome.
5. Restart the worker and verify state persists. Check report counts and revoke alerts.
6. Run typecheck, all unit and integration tests, browser tests and the production build. Record authorized live checks separately.

**Pass** — The complete journey works through real application routes and persistence. Fixture coverage is explicitly distinguished from live connector verification.
