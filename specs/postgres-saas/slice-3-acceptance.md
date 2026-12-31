> **Historical record (PostgreSQL cutover planning).** The cutover and SQLite removal are complete. `POSTGRES_STAGING_ENABLED`, SQLite imports and the `/api/stage/*` API described in this record no longer exist. PostgreSQL is the only active database. These documents are not current runbooks. See [README](../../README.md) and [docs/sqlite-removal.md](../../docs/sqlite-removal.md).

# Slice 3 review evidence — self-service registration and private workspaces

Status: **implemented and locally verified; awaiting PM acceptance. Slice 4 has
not started.** Production signup remains disabled.

## Scope and boundary

This slice adds a staging-only registration path for a new customer. It creates a
private workspace atomically, keeps it inaccessible until the email is verified,
and adds verification, resend, login, logout and password recovery. Existing
legacy username sign-in is preserved and is never automatically linked to a
matching email signup.

The path requires both `POSTGRES_STAGING_ENABLED=true` and a separate, default-off
`POSTGRES_STAGING_SIGNUP_ENABLED=true`. The default test proves the signup switch
alone cannot open the path, and no production registration flag was changed.

## What changed

- `0004_slice3_signup.sql` adds `auth_tokens`, with purpose, expiry, use and
  revocation timestamps, a unique token-hash index and tenant/user indexes.
- `src/modules/auth/registration.ts` implements the signup transaction,
  verification, resend, recovery and reset. Account uniqueness is enforced by the
  database; a duplicate or concurrent signup creates no second account, workspace,
  membership, profile, onboarding row or token.
- Verification and reset tokens are random 32-byte values. Only SHA-256 hashes
  are stored. Tokens are single-use and purpose-specific; resend revokes the
  previous token; reset expires after 30 minutes and revokes all sessions.
- `src/modules/auth/email-delivery.ts` adds the explicitly selected test email
  adapter. It writes JSON messages with restrictive permissions for automated
  tests; no live email provider is called.
- The signup, verification, resend, forgot-password and reset-password pages and
  their CSRF-protected API routes are under `/stage` and `/api/stage`.
- The existing email-or-username login remains available. Unverified accounts
  receive the generic login failure and acquire no session; legacy username
  accounts continue to work.
- `neon-runtime-role-grants.sql` and its privilege check now include the minimal
  user, workspace, membership, profile and token DML used by signup.
- The workspace copy now describes the staging signup path instead of claiming
  that all registration remains disabled.

## Verification results

Environment: disposable local PostgreSQL 16.16 on `127.0.0.1`; synthetic accounts
and local test email files only. Browser checks ran against the local Next.js
development server with the two staging flags and the test adapter enabled.

- `tests/integration/postgres-registration.test.ts` — **8 passed**. Coverage:
  atomic account/workspace provisioning, unverified login denial, concurrent
  duplicate signup, token hashing, expiry, resend supersession, single-use
  verification, resend throttling, generic unknown recovery, password reset and
  session revocation, legacy username login, no signup linking, and two private
  workspaces including a forged cross-workspace session.
- `tests/integration/postgres-migrations.test.ts` — **7 passed**, including the
  four-migration baseline, additive migration and concurrent-run checks.
- `tests/unit/postgres-staging-flags.test.ts` — **3 passed**, proving the
  PostgreSQL path and signup switch are off by default and independent.
- Final full `npm test` with `TEST_DATABASE_URL` — **431 passed in 89 files**.
- `npm run typecheck` — passed.
- `npm run build` — passed; the stage signup routes are emitted and there is no
  test-email tracing warning.
- `npm run postgres:seed-3-e2e` — created a fresh `pr_e2e_slice3` database,
  applied migrations `0001`–`0004` and bootstrapped the legacy owner.
- Playwright `tests/e2e/postgres-stage-signup.spec.ts` — **1 journey passed**.
  Two independent browser contexts registered and verified separate customers,
  both remained signed in, one renamed its workspace and the other remained on
  its own default workspace. It also proved:
  - direct workspace access redirects an unverified account to login;
  - an unverified account cannot sign in;
  - a verification link works once and fails on reuse;
  - recovery succeeds once and fails on reuse;
  - the old password fails after reset and the new password succeeds;
  - the legacy username still signs in;
  - no external browser request was made.
- Screenshot: `screenshots/postgres-3-signup-workspace.png`.

A pre-existing worker-startup timing test failed once under parallel load and
passed both in isolation and in the final full-suite run. No Slice 3 test failed
in the final result.

## Acceptance criteria mapped to this checkpoint

| Criterion | Evidence |
| --- | --- |
| AC-3.1 — A and B register independently, receive private workspaces and remain simultaneously signed in | Eight integration checks include two verified customers with separate workspace IDs; browser journey uses two independent contexts and confirms each account's own identity and unchanged workspace. |
| AC-3.2 — Unverified accounts can only reach verification/resend/logout/recovery; direct workspace URLs reveal no content | Unverified login returns the generic failure; browser direct-URL check redirects to login; verification links are required before workspace access. |
| AC-3.3 — Valid verification unlocks; invalid, reused, expired and superseded links fail safely | Integration covers success, reuse, expiry and resend supersession; browser covers success and reuse. |
| AC-3.4 — Concurrent same-email registration creates one account without orphans | Four concurrent signup transactions produce one created result, three existing results, and one user/workspace/membership/profile/onboarding/token row. |
| AC-3.5 — Recovery only through a verified address and reset revokes existing sessions | Unverified and username-only accounts receive no email; reset revokes the captured session, invalidates the old password and consumes the token once. |
| AC-3.6 — Legacy usernames still work; no automatic legacy linking | Integration verifies legacy username login and duplicate email handling; browser verifies legacy username login; no linking path was added. |
| AC-3.7 — Production signup remains disabled | Separate default-off flags, three flag tests, stage-only routes, and no production configuration or deployment change. |

## Review status and external dependency

Production signup is not enabled and this evidence does not claim it is ready for
public launch. Slice 4 database-level isolation and later gates are still
required. The provider-contribution ID mapping follow-up recorded at 2B acceptance
remains unchanged and is not part of this slice.

**Live email remains an external dependency.** This slice verifies link
generation and delivery through the labelled test adapter only. Before a real
staging demo or production launch, a verified provider, sender domain, delivery
and bounce handling must be authorized and tested separately. The test adapter
must not be used to claim deliverability.

**Awaiting PM review and acceptance of Slice 3.** Do not begin Slice 4 until that
acceptance is recorded.
