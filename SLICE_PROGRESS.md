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
