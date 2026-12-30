# Slice 4 and Slice 5 — local verification record

**Status:** Implemented and locally verified; awaiting PM acceptance.
**Date:** 2026-12-30
**Scope:** PostgreSQL tenant isolation security gate (Slice 4) and independent manual profile/onboarding (Slice 5).

## Database and security controls

- Added migrations `0005` through `0008`.
- Runtime role is a non-owner login with `NOINHERIT` and `NOBYPASSRLS`.
- Every customer-owned table has forced RLS with transaction-local workspace/user context.
- Added composite `(workspace_id, id)` keys and composite tenant foreign keys.
- Added narrow pre-login policies for login identifier lookup, auth-token locking and verification/password-reset account locking.
- Committed and rolled-back transactions clear tenant context before pooled connections are released.
- Confirmed profile facts are unique per workspace, profile, topic and normalized label; rejected facts remain in history.

## Slice 4 evidence

- `tests/integration/postgres-rls-isolation.test.ts`: 7/7 passing.
  - Runtime role cannot own or bypass RLS.
  - Every customer table has forced RLS.
  - Two signed-in customers cannot read or mutate each other's records.
  - No-context queries return no tenant rows.
  - Cross-tenant parent references fail at the database boundary.
  - Tenant context is cleared after commit and rollback.
  - Login bootstrap stays narrow.
  - Forged URL, object and payload identifiers are denied through real route handlers.
- `specs/postgres-saas/neon-runtime-role-grants.sql` and `neon-runtime-role-check.sql` now cover all delivered tables through migration `0008`.

## Slice 5 evidence

- `tests/integration/postgres-profile-onboarding.test.ts`: 5/5 passing.
  - Two verified customers build, confirm, edit and reject facts independently.
  - A customer cannot mutate another customer's fact by ID.
  - Sign-out/sign-in resumes the correct onboarding step and own facts.
  - Finish guards require a confirmed profile fact and an active track.
  - Duplicate confirmed labels return a conflict while rejected history remains auditable.
  - Rejected facts are excluded from confirmed profile output.
- `src/app/stage/profile/profile-workbench.tsx`:
  - Clearly labels manual entry as the only path while model extraction is disabled.
  - Adds a separate **Confirmed profile output** section.
  - Keeps rejected facts in the audit list.
- `tests/e2e/postgres-stage-profile-onboarding.spec.ts`:
  - Browser journey passed with two isolated customers.
  - Manual entry, edit, reject, audit output, onboarding resume, sign-out/sign-in, finish guards, mobile overflow, reduced motion, keyboard operation and axe WCAG checks passed.
  - Zero external provider requests were observed.

## Verification results

- `npm run typecheck` — passed.
- `npm run build` — passed; all routes compiled.
- Full test suite, serial for stable PostgreSQL setup:
  - Command: `TEST_DATABASE_URL=... npm test -- --no-file-parallelism --testTimeout=60000 --hookTimeout=60000`
  - Result: **91 test files passed, 443 tests passed, 0 failed, 0 skipped**.
- Real browser journeys against a production build:
  - `tests/e2e/postgres-stage-profile-onboarding.spec.ts` — passed.
  - `tests/e2e/postgres-stage-signup.spec.ts` — passed.
  - The browser run used a disposable PostgreSQL 16 database and a non-owner runtime role.
  - Staging-only flags were required for signup; the email-delivery adapter was the local test sink.

## Remaining limits

- Production registration remains disabled.
- Gemini/model extraction, Box, automation and live providers remain disabled for this scope.
- This record is local evidence only; no PM acceptance or production cutover is claimed.
