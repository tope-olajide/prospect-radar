> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Slice 1 — Secure workspace and onboarding

**Goal** — A fresh owner can sign in, review a profile, activate several tracks and return to the same saved state. Every workspace page and mutation is protected. The responsive visual shell is usable from the first slice.

**Prerequisites** — Read the shared [guide rules](README.md), the existing schema and the installed Next.js guides on layouts, authentication, data security and CSS. Use an isolated database for tests. Preserve the current database during migration tests.

<a id="task-1-1"></a>

### 1.1 Remove unsafe startup seeding

**Edit** — `src/app/layout.tsx`, `src/lib/seed.ts`, `src/lib/config.ts`. Move owner provisioning to an explicit server-only setup command. Reject default production credentials and make initialization atomic.  
**Requirements** — REQ-01, REQ-36.  
**Run** — `npm test -- tests/integration/auth.test.ts`. The test file is a target path and may need to be created.

1. Inspect src/app/layout.tsx and src/lib/seed.ts. Remove owner creation from the root layout. Rendering and building a page must never create credentials or open a database merely to seed it.
2. Add an explicit server-only provisioning command. Read the owner username and password from server configuration or a secure interactive setup path. Reject missing credentials and the development default in production.
3. Hash the password before opening the write transaction. Inside one transaction insert the workspace and credential. Handle a concurrent unique-key conflict without leaving an orphan workspace. Never replace an existing password implicitly.
4. Keep a test-only fixture helper for browser tests. Configure the test server explicitly so the fixture cannot activate in production.
5. Write tests for two simultaneous provisioning attempts, an existing owner, missing configuration and a production build without seed credentials.

**Pass** — One owner and one workspace exist after concurrent setup. Build completes without creating an owner. No password or hash appears in logs.

<a id="task-1-2"></a>

### 1.2 Repair database foundation

**Edit** — `src/db/client.ts`, `src/db/schema.ts`, `src/db/migrations`. Align typed schema and migrations with the design. Add foreign keys, workspace indexes and transactional upgrades.  
**Requirements** — REQ-01, REQ-02, REQ-03, REQ-34, REQ-36.  
**Run** — `npm test -- tests/integration/storage.test.ts`. The test file is a target path and may need to be created.

1. Compare src/db/schema.ts and src/db/client.ts with design section 4. Inventory the existing tables before writing a migration. Include tables currently created only in raw SQL.
2. Add a schema version and ordered migrations. Create missing profiles, workspace ownership relations, unique source identities, run/job and notification tables as their slices require. Keep foreign keys and WAL enabled.
3. Map legacy profile rows whose profile_id equals a workspace ID to a real profile row. Preserve IDs where possible. Reject ambiguous orphaned records with a recoverable migration error.
4. Back up a consistent SQLite snapshot before migrating existing data. Apply each migration transactionally and refuse a database newer than the application supports.
5. Test a fresh database and a fixture representing the current inline schema. Check foreign keys, uniqueness, restart and rollback after an injected migration failure.

**Pass** — Reopening the upgraded database preserves the owner, tracks and evidence. TypeScript schema and physical columns agree.

<a id="task-1-3"></a>

### 1.3 Resolve the real Fly connector gateway

**Edit** — `src/integrations/gateway`, `src/integrations/validation`. Replace assumed environment-only discovery with the authorized Sprite connector discovery mechanism. Allowlist supported operations and keep gateway credentials server-side.  
**Requirements** — REQ-07, REQ-42, REQ-51.  
**Run** — `npm test -- tests/integration/gateway.test.ts`. The test file is a target path and may need to be created.

1. Inspect src/integrations/gateway and the installed Sprite connector discovery output in an authorized environment. Replace assumptions about CONNECTOR_*_URL with the supported discovery mechanism.
2. Normalize discovery into server-only records containing provider name, connection state and allowed operations. Keep raw endpoints and credentials on the server.
3. Create a fixed operation map per provider. Reject unknown operations and untrusted paths before any network request. Validate response shape and bound time and size.
4. Return safe states such as setup required, restricted or reauthorization required when discovery cannot authorize a call. Do not silently use a direct provider key.
5. Test missing discovery, malformed responses, forbidden operations and redaction with a fake transport. Keep live checks separately gated.

**Pass** — No client response or model prompt contains a gateway URL or credential. No fabricated connector is marked connected.

<a id="task-1-4"></a>

### 1.4 Configure the durable Fly runtime

**Edit** — `src/integrations/fly`, `src/jobs`, `src/lib/config.ts`. Implement validated web and private worker service configuration for a named Sprite and durable data path. Avoid starting services or provisioning accounts during build.  
**Requirements** — REQ-36.  
**Run** — `npm test -- tests/integration/fly-runtime.test.ts`. The test file is a target path and may need to be created.

1. Inspect src/integrations/fly/runtime.ts. Define validated server configuration for the named Sprite, HTTP port, durable data path and private worker command.
2. Provide separate web and worker entry points. Both use the same durable database path. Validate the path in the target runtime and reject a public service without application authentication.
3. Ensure importing configuration has no provisioning, network or service-start side effects. Expose a safe health response without workspace data.
4. Test invalid ports, unsafe paths, private worker configuration and restarts against a temporary durable directory.

**Pass** — Configuration tests pass and the production build does not start services. Actual Sprite durability remains unverified until an authorized runtime check.

<a id="task-1-5"></a>

### 1.5 Enforce authenticated boundaries

**Edit** — `src/lib/session.ts`, `src/modules/auth`, `src/lib/authorization.ts`, `src/app/api/auth`. Centralize session and ownership checks, production cookie flags, CSRF and origin checks, durable throttling and safe errors.  
**Requirements** — REQ-01, REQ-34.  
**Run** — `npm test -- tests/integration/auth.test.ts`. The test file is a target path and may need to be created.

1. Add a shared server helper that reads pr_session, hashes the token and resolves the active workspace. Return 401 for an absent or expired session.
2. Set HttpOnly, SameSite=Lax, path=/ and Secure in production over HTTPS. Store only token hashes and revoke them on logout.
3. Add a pre-login CSRF nonce, rotate it after login and enforce same-origin plus CSRF checks on mutations. Do not apply cookie CSRF rules to signed webhooks or token-authorized public routes.
4. Replace the process-local throttle with persistent bounded attempts. Use a trusted request identity and normalized account key. Return 429 when blocked.
5. Add Zod schemas for login and onboarding input. Scope every update by the session workspace, including evidence removal via its parent file.
6. Test expired sessions, another workspace's record, missing CSRF, invalid bodies, throttle reset and logout revocation.

**Pass** — A valid owner can mutate their data. Other owners cannot read or modify it, and rejected requests cause no writes.

<a id="task-1-6"></a>

### 1.6 Unify workspace routes

**Edit** — `src/app/(workspace)`, `src/app/workspace`, `src/app/(auth)`. Choose canonical /workspace routes, guard every page and redirect legacy stubs. Make logout revoke the session and redirect.  
**Requirements** — REQ-01, REQ-32, REQ-40.  
**Run** — `npm run test:e2e -- tests/e2e/auth.spec.ts`. The test file is a target path and may need to be created.

1. Use /workspace as the canonical route prefix. Move guarded pages into one shared workspace layout and remove conflicting route definitions.
2. Redirect /overview and /agent to their canonical guarded pages. Redirect an unauthenticated request to /login with a safe local return path.
3. Make / route to the appropriate sign-in or workspace entry. Never render a workspace ID as the primary interface.
4. Change logout to a CSRF-protected mutation followed by a redirect to login. Test direct navigation to every existing workspace page before and after logout.

**Pass** — No workspace content is visible without a session. Legacy links lead to the correct protected screen.

<a id="task-1-7"></a>

### 1.7 Build the visual system in the secure shell

**Edit** — `src/app/globals.css`, `src/app/layout.tsx`, `src/components/shell`, `src/components/ui`. Import design tokens, typography, responsive navigation, accessible controls and reduced-motion defaults from the UI direction. Connect navigation as slices land.  
**Requirements** — REQ-32, REQ-35.  
**Run** — `npm run test:e2e -- tests/e2e/shell.spec.ts`. The test file is a target path and may need to be created.

1. Add src/app/globals.css and import it in the root layout. Define the exact canvas, surface, text, border and accent tokens from the UI direction.
2. Create reusable Button, Field, StatusBadge, Panel, EmptyState and Dialog components with visible focus and accessible names. Keep native button and input semantics.
3. Build a 240 px desktop navigation rail and a labelled mobile drawer. Display the current route and workspace. Hide unavailable destinations or show an explicit setup state until their slices connect them.
4. Create a top bar with the page title and Ask entry point. Keep modal focus inside the dialog and restore focus to its trigger on close.
5. Add CSS transitions for hover, focus and navigation. Apply prefers-reduced-motion to all animations. Keep decorative visuals out of the accessibility tree.
6. Test shell navigation at 1440×900, 768×1024 and 390×844. Check keyboard order, active route, drawer dismissal, overflow and reduced motion.

**Pass** — The authenticated workspace has a coherent visual identity on desktop and mobile. Every visible navigation item leads to a real route or clearly explained setup state.

<a id="task-1-8"></a>

### 1.8 Create real profile review

**Edit** — `src/modules/profile`, `src/integrations/gemini`, `src/app/api/onboarding`. Validate model consent and structured output through the supported Fly gateway. Persist proposed, edited and rejected facts with provenance. Offer manual entry on failure.  
**Requirements** — REQ-02, REQ-07.  
**Run** — `npm test -- tests/integration/profile.test.ts`. The test file is a target path and may need to be created.

1. Add GET /api/profile, POST /api/profile/proposals and POST /api/profile/facts/:id/decision. Validate description length, decision enum and optional edited value.
2. Save submitted text only with the owner's permission. Show the configured model's data-processing terms before sending professional content to the Fly Gemini connector.
3. Send minimal redacted text through the authorized model route. Parse structured facts with Zod and reject malformed results. Retry once within budget, then offer manual entry.
4. Persist proposed facts with source type, confidence and checkedAt. Confirm or edit into confirmed status. Reject into rejected status and exclude from matching and generation.
5. Connect review cards with editable fields and confirm/reject actions. Show pending and failure states without losing the user's draft.
6. Test a valid proposal, invalid model output, denied consent, manual entry and rejected fact exclusion. Verify cross-workspace fact IDs return 404.

**Pass** — A reviewed skill survives reload and is available to matching. A rejected skill is absent from matching.

<a id="task-1-9"></a>

### 1.9 Connect independent track preferences

**Edit** — `src/modules/tracks`, `src/app/api/onboarding`, `src/components/onboarding`. Persist and validate separate Career, Client Acquisition and Project settings, weights and confirmation. Pause tracks without losing settings.  
**Requirements** — REQ-03, REQ-38.  
**Run** — `npm test -- tests/integration/tracks.test.ts`. The test file is a target path and may need to be created.

1. Add PUT /api/tracks/:type for career, client and project. Validate per-track preferences and nonnegative scoring weights with a nonzero total.
2. Persist one track per profile and type. Store location, work mode, compensation or rate, availability, industries and exclusions where relevant.
3. Require explicit activation confirmation. Pausing preserves settings and excludes the track from new searches and alerts.
4. Build three independent track cards with labelled inputs and save feedback. Do not overwrite other tracks when one card changes.
5. Test two active tracks, a paused track, invalid weights and a preference update that affects the next assessment.

**Pass** — Reload shows each track's own values. Pausing Career leaves Client Acquisition unchanged.

<a id="task-1-10"></a>

### 1.10 Finish resumable onboarding

**Edit** — `src/app/workspace/onboarding`, `src/components/onboarding`, `src/modules/profile`. Connect step progress, editable facts and independent track cards to saved state. Offer optional Box and email setup when available.  
**Requirements** — REQ-02, REQ-03, REQ-35, REQ-40.  
**Run** — `npm run test:e2e -- tests/e2e/onboarding.spec.ts`. The test file is a target path and may need to be created.

1. Persist onboarding progress and incomplete step data for the workspace. Record completed steps only after their writes succeed.
2. Connect steps for profile description, fact review, track selection and optional Box and email setup. Allow optional setup to be skipped without claiming it is connected.
3. Restore the last saved step on return. Show field-level errors and retain unsaved input when a request fails.
4. Test leaving after profile review, reopening in a new browser context, changing a track and completing onboarding.

**Pass** — Refreshing or signing in again restores saved progress. The completion screen reflects the actual saved state.

<a id="task-1-11"></a>

### 1.11 Add purposeful onboarding motion

**Edit** — `src/components/ui`, `src/components/onboarding`, `src/app/globals.css`. Animate step changes and control feedback using the proposed timings. Preserve focus and disable movement under reduced motion.  
**Requirements** — REQ-35.  
**Run** — `npm run test:e2e -- tests/e2e/onboarding-motion.spec.ts`. The test file is a target path and may need to be created.

1. Animate step entry with a 180 ms opacity transition and at most 8 px translation. Do not animate form height or reposition focused fields.
2. Use 120–180 ms color transitions on track selection. Provide a visible checkmark and text for selection.
3. Disable movement when reduced motion is requested. Move focus to the new step heading after navigation and announce save failures.
4. Test step navigation with keyboard only, reduced motion and a 390 px viewport. Capture a stable screenshot after animations settle.

**Pass** — No focus is lost, no content overflows and reduced-motion mode shows the same state immediately.

### Slice gate

Run typecheck, the workspace integration tests, shell and onboarding browser tests, and the production build. Do not proceed while build, auth or persistence checks fail.
