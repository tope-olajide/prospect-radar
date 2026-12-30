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
