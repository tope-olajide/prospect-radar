# PostgreSQL staging slice progress

Production remains on SQLite. Each entry is local staging evidence, not PM acceptance or production cutover.

## Slice 6 — Independent track settings

**Status:** Implemented and locally verified; awaiting PM acceptance.

**Implemented**
- Tenant-context track repository and confirmation-gated activation were already present from Slice 5; verified and hardened here.
- Track writes now reject unknown/forged ownership fields instead of silently stripping them.
- Added an explicit unique `(workspace_id, type)` constraint.
- Successful track writes advance onboarding step 3 without enqueuing discovery work.
- Added two-customer repository/HTTP tests for distinct settings, pause persistence after sign-in, validation, cross-tenant payload denial and zero job-store writes.
- Extended the authenticated browser journey to cover inline JSON validation and persistence after sign-out/sign-in.

**Verification evidence (2026-12-30, local disposable PostgreSQL 16)**
- `npx vitest run tests/integration/postgres-tracks.test.ts --testTimeout=60000 --hookTimeout=60000` — 4 tests passed.
- `npm run typecheck` — passed.
- `npm run build` — passed.
- `npx playwright test --config playwright.stage.config.ts tests/e2e/postgres-stage-profile-onboarding.spec.ts` — 1 browser journey passed, including the Slice 6 sign-out/sign-in persistence checks.
- Migrations applied: 0001 through 0009.

**Known boundary**
- Scheduling and discovery work remain disabled for this slice.
- External providers were not called.

## Slice 7 — Customer-specific Box authorization and evidence isolation

**Status:** Implemented and locally verified with a provider double; awaiting PM acceptance. Live Box verification: **unverified** (no authorized Box app credentials or user consent in this environment).

**Implemented**
- Added `box_connections`, `box_oauth_states` and `box_folders` with composite workspace constraints and forced RLS; evidence files now require a same-workspace Box connection.
- Added hashed, single-use, expiring OAuth state bound to user, workspace, callback and PKCE verifier.
- Added AES-256-GCM token encryption with AAD context binding, a versioned keyring, active-key rotation and no token exposure in responses.
- Added a real HTTP Box OAuth provider plus deterministic local/test provider double.
- Added owner-only staging routes for connect, callback, folder listing/selection, file import, evidence listing and disconnect. Manual profile/evidence journeys remain independent of Box configuration.
- Enforced a least-privilege OAuth scope allowlist and a per-connection folder allowlist on all reads and imports.
- Updated runtime-role grants and role checks for the new tables and evidence write paths.

**Verification evidence (2026-12-30, local disposable PostgreSQL 16)**
- `npx vitest run tests/integration/box-oauth.test.ts tests/integration/box-isolation.test.ts tests/integration/postgres-rls-isolation.test.ts --testTimeout=60000 --hookTimeout=60000` — 14 tests passed.
- `npm run typecheck` — passed.
- `npm run build` — passed.
- `npx playwright test --config playwright.stage.config.ts tests/e2e/postgres-stage-box.spec.ts` — 1 browser journey passed through connect, folder approval, evidence import, disconnect and token non-disclosure checks.
- Migrations applied: 0001 through 0010.
- The browser journey and failure tests used a deterministic provider double, not live Box.

**Known boundary**
- AC-7.7 remains live-unverified until an operator supplies an authorized Box developer app and completes an approved live check.
- No background Box sync worker exists yet; future workers must reuse the same workspace context and folder checks.

## Slice 8 - Authorized Gemini processing and per-workspace budgets

**Status:** Implemented and locally verified with a deterministic provider double; awaiting PM acceptance. Live Gemini verification: **unverified** (no authorized live credentials or spend approval in this environment; zero live provider calls and zero spend claimed).

**Implemented**
- Added `gemini_consents`, `gemini_budgets` and `gemini_request_results` plus `provider_contribution_refs` mapping in migration 0011, with composite tenant keys, forced RLS and runtime-role grants.
- Added owner-only consent capture/withdrawal keyed to a versioned processing policy, with recheck at request time and append-only decision history.
- Added operator-managed per-workspace budgets (request units, daily/monthly/total, calendar-UTC reset) and transactional reservation, release/settlement, retry idempotency and attribution in the usage ledger.
- Reserved budget capacity with a transaction-scoped advisory lock instead of `FOR UPDATE`, because the runtime role has SELECT-only access to operator-managed budgets; regression tests now apply the least-privilege Gemini grants.
- Added a workspace-scoped sweep that releases expired (`>2 minutes`) reservations as failed with `reservation_expired` and zero actual units before status and new reservations, with ledger reconciliation coverage.
- Added policy/feature gating, provider/route allowlist enforcement, deterministic test double, safe failure mapping and redaction of profile text before the request leaves the platform; disabled flags, live-disabled and allowlist mismatches are proven to make zero `fetch` calls, and provider errors are not echoed with prompt secrets.
- Added owner-only profile extraction panel showing consent, used/remaining budget, blocked/error states and manual-entry fallback without exposing provider secrets; model-assisted extraction stays disabled by default and has no background or scheduled calls.
- Added operator scripts for budget configuration and aggregate usage reporting that contains no prompts or tenant content.
- Updated runtime-role grants/checks for the new tables and the usage-ledger write path, and now populate `provider_contribution_refs` during Batch 2B import without changing the preserved legacy arrays. Migration 0012 repairs prior mappings and reconciles the canonical `source_observation` alias type with legacy `observation` rows.
- Added route-level A/B HTTP tests covering attribution, replay idempotency and exhausted-budget isolation through the real extraction endpoint with the labelled test double.
- Also repaired two pre-existing regression gaps found by the full suite: Batch 2B legacy import now assigns its evidence to a non-usable legacy Box placeholder connection, and migration baseline expectations include migrations 0009-0012.

**Verification evidence (2026-12-31, local disposable PostgreSQL 16)**
- `npx vitest run tests/integration/gemini-consent.test.ts tests/integration/gemini-budget.test.ts tests/integration/gemini-contribution-refs.test.ts tests/integration/postgres-import-2b.test.ts tests/integration/postgres-migrations.test.ts --testTimeout=60000 --hookTimeout=60000` - 5 files, 27 tests passed (includes stale reservation release, route-level A/B HTTP, network-spy zero-fetch and import ref population coverage).
- Full suite: `npm test -- --no-file-parallelism --testTimeout=60000 --hookTimeout=60000` - 97 files, 469 tests passed.
- `npm run typecheck` - passed.
- `npm run build` - passed.
- `npx playwright test --config playwright.stage.config.ts tests/e2e/postgres-stage-gemini.spec.ts` with the provider double - 1 browser journey passed (consent, proposed fact extraction, exhausted-budget block, consent withdrawal, manual entry).
- `npx playwright test --config playwright.stage.config.ts tests/e2e/postgres-stage-profile-onboarding.spec.ts` against a Gemini-disabled server - 1 browser journey passed.
- Operator scripts verified against the migrated staging database: budget set to 1 request/month and usage report returned only aggregate workspace/provider/model/operation/status/request counts and units with no prompts or tenant content.
- Migrations applied: 0001 through 0012.
- The browser journeys and all model tests used a deterministic provider double, not live Gemini.

**Known boundary**
- AC-8.7 remains live-unverified until an operator approves a Gemini route/credentials, confirmed free/paid terms and a measured live cap.
- D4/D9 budget defaults and spend authorization remain pending; no default budget is authorized and the feature remains off unless explicitly configured.
- No background or scheduled model calls exist; manual profile entry remains available when Gemini is unavailable.
