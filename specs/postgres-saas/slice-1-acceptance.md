> **Historical record (PostgreSQL cutover planning).** The cutover and SQLite removal are complete. `POSTGRES_STAGING_ENABLED`, SQLite imports and the `/api/stage/*` API described in this record no longer exist. PostgreSQL is the only active database. These documents are not current runbooks. See [README](../../README.md) and [docs/sqlite-removal.md](../../docs/sqlite-removal.md).

# Slice 1 acceptance report — PostgreSQL staging journey

**Status:** Implementation complete for PM review. This report does **not**
accept the slice or authorize Slice 2.
**Date:** 2026-12-30
**Baseline:** `2c8ca85` (`main`)
**Production:** unchanged; still SQLite.

## Delivered

- A gated PostgreSQL staging path with its own identity and workspace model:
  `users`, `workspaces`, `workspace_memberships`, `sessions`,
  `auth_throttle` and `postgres_migrations`.
- An advisory-locked migration runner with a checksum ledger, plus migrate
  and one-time owner-bootstrap CLI commands.
- Verified email/password sign-in by email or legacy-style username, scrypt
  password hashing, hashed session tokens, eight-hour expiry, revocation,
  login throttling, CSRF binding, same-origin checks and sign out.
- A real `/stage/login` and `/stage/workspace` journey with no public
  registration and no links from the production application.
- Integration and browser tests covering migrations, session isolation,
  cross-owner changes, CSRF/origin rejection, logout, throttling, rename
  persistence and the disabled route gate.

## Evidence

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| Focused Postgres tests: `postgres-migrations.test.ts` and `postgres-auth.test.ts` | 13 passed (5 migration, 8 auth) |
| Full suite: `npm test` against the disposable PostgreSQL database | **401 passed across 83 files** |
| `npm run build` | Passed |
| Browser journey: `npx playwright test tests/e2e/postgres-stage.spec.ts` | 1 passed |
| Database under test | Local PostgreSQL 18.4, disposable trust-auth cluster |

The browser journey used the real Next.js UI and a synthetic owner. The
screenshot is [slice1-staging-workspace-settings.png](../../screenshots/slice1-staging-workspace-settings.png).

The captured auth logs used structured event names, outcome reasons and
user/workspace IDs. No password, session token, hash or connection secret was
logged. The browser assertion confirms the entered password is absent from the
workspace HTML.

## Acceptance criteria mapping

- **AC-1.1 (local):** Fresh migration applies `0001` once; the second run is a
  no-op; an altered applied checksum fails. Verified on local PostgreSQL 18.4.
  A fresh Neon branch is still required before external staging sign-off.
- **AC-1.2:** The synthetic owner signs in, sees one owned workspace, renames
  it, reloads and observes the new name in a second browser context. Passed.
- **AC-1.3:** Anonymous reads return 401; expired and revoked sessions do not
  resolve; a session whose workspace was changed beneath it receives 401 on
  the route. Passed.
- **AC-1.4:** Bad passwords are rejected and the sixth attempt is throttled;
  missing CSRF and a foreign origin are rejected; the database stores only a
  hashed session token. Passed.
- **AC-1.5 (local evidence):** The journey ran through PostgreSQL, and no
  production environment, deployment, DNS or public service was changed.

## Deliberately not included

- No public registration, verification-email delivery, password reset or
  account recovery.
- No production cutover, production data copy or legacy-account migration.
- No RLS policies or composite tenant foreign keys; those remain Slice 4.
- No migration of profile, track, evidence, opportunity, Box, document or job
  data; those remain gated under Slice 2A and 2B.
- No live provider or notification operations.

## Decisions and open gates

- The plan still records D1, D2 and D10 as explicit approval gates. No real
  Neon project, branch, role or production credential was created or used in
  this work.
- Before calling Slice 1 externally accepted, the PM should authorize a
  dedicated Neon staging branch with separate migration and runtime roles,
  repeat the migration/bootstrap/browser journey there and record that
  result.
- Slice 2 must not begin until this report is reviewed and the separate 2A
  checkpoint is explicitly accepted. This work stops here.

## Rollback and data handling

The migration is additive and the staging path is behind a flag. Staging
rollback is to disable the gate, stop the app and reset/recycle its disposable
branch. The disposable local cluster and all synthetic test accounts were
stopped and removed after verification; the screenshot is the only retained
artifact containing the synthetic staging email.
