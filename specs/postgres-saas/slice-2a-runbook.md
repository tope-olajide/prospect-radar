> **Historical record (PostgreSQL cutover planning).** The cutover and SQLite removal are complete. `POSTGRES_STAGING_ENABLED`, SQLite imports and the `/api/stage/*` API described in this record no longer exist. PostgreSQL is the only active database. These documents are not current runbooks. See [README](../../README.md) and [docs/sqlite-removal.md](../../docs/sqlite-removal.md).

# Slice 2A runbook — PostgreSQL staging profile, onboarding and tracks

Status: implemented for PM review. This is a staging-only batch; the public
application still uses SQLite. Batch 2B has not started. This document does not
claim that Slice 2 is complete.

## Hard boundaries

- Keep `POSTGRES_STAGING_ENABLED` unset or `false` in production. When it is
  not exactly `true`, `/stage/*` and `/api/stage/*` return 404.
- Do not enable public registration. The stage auth surface is login, logout and
  CSRF only; there is no signup or password-reset route.
- Use an approved synthetic or staging copy. Do not point this batch at the
  production SQLite database or reuse production secrets.
- No live Gemini, Box, mailing, scheduling or other provider call is part of
  batch 2A. The profile, fact, onboarding and track routes use PostgreSQL only.
- Batch 2B owns evidence, opportunities, documents, discovery, usage and
  job/outbox state. `profile_facts.evidence_item_id` stays null in 2A; the source
  reference is retained in `legacy_evidence_item_id` for the later link step.
- No public route is changed by this batch. All new screens and APIs live behind
  the stage gate and separate `pr_pg_session` / `pr_pg_csrf` cookies.

## What this batch maps

| Legacy source | PostgreSQL target | Notes |
| --- | --- | --- |
| `workspaces` | `workspaces`, `legacy_aliases` | Adds `settings_json`. A canonical unused UUID may be retained; a collision gets a new UUID. |
| `owner_credentials` | `users`, `workspace_memberships`, `legacy_aliases` | Preserves username and password hash. No email is invented. |
| `profiles` | `profiles`, `legacy_aliases` | Includes legacy AI-processing consent. |
| `profile_facts` | `profile_facts`, `legacy_aliases` | Preserves source, confidence, status and dates. Evidence is a legacy text reference in 2A. |
| `onboarding_state` | `onboarding_state` | Preserves completed steps and draft. |
| `tracks` | `tracks`, `legacy_aliases` | Preserves preferences, weights and search strategy. Legacy track IDs are usually text, so they receive UUIDs. |

Every first import creates a workspace-scoped alias, including when a UUID was
preserved. The same text ID in another workspace never resolves outside that
workspace. A re-import resolves the same target IDs. Duplicate or conflicting
owner usernames fail the whole import rather than merging accounts. A missing or
ambiguous relationship fails before any target rows are kept.

The 2A target tables are `workspaces.settings_json`, `legacy_aliases`, `profiles`,
`profile_facts`, `onboarding_state` and `tracks`. `profile_facts` and `tracks` use
tenant-scoped composite foreign keys to the profile, so a row cannot point at
another workspace's profile.

## Configuration

| Variable | Used by | Purpose |
| --- | --- | --- |
| `POSTGRES_STAGING_ENABLED` | Web app and operator commands | Must be exactly `true` for stage routes and staging commands. |
| `POSTGRES_STAGING_DATABASE_URL` | Web app | Runtime staging database connection. |
| `POSTGRES_STAGING_MIGRATION_URL` | Migrate and 2A import commands | Operator-only migration credential. |
| `POSTGRES_STAGING_IMPORT_SOURCE` | 2A import command | Optional read-only SQLite snapshot path when `--source` is omitted. |
| `TEST_DATABASE_URL` | PostgreSQL integration tests | Disposable test database connection. |
| `POSTGRES_STAGING_TEST_SCHEMA` | PostgreSQL integration tests | Test-only schema selector, read only when `NODE_ENV=test`. Never set it for a deployment. |

The staging web process needs `POSTGRES_STAGING_DATABASE_URL`; it does not need
the migration credential. Do not reuse a production branch or production
database for staging.

## Apply migrations

Run migrations once against the staging database before importing:

```powershell
$env:POSTGRES_STAGING_ENABLED = 'true'
$env:POSTGRES_STAGING_MIGRATION_URL = 'postgresql://<migration-role>:<password>@<staging-host>/<database>?sslmode=require'
npm run postgres:migrate
```

The runner applies pending migrations in order under one advisory lock. A fresh
database gets `0001` and `0002`; an existing Slice 1 database gets only `0002`.
A checksum mismatch stops the run without applying anything. Never edit a
migration that has already been released.

## Rehearse and import

Use a verified SQLite snapshot. Never point the importer at a writable
production database. The importer opens the SQLite source read-only and does not
log row payloads.

```powershell
$env:POSTGRES_STAGING_ENABLED = 'true'
$env:POSTGRES_STAGING_MIGRATION_URL = 'postgresql://<migration-role>:<password>@<staging-host>/<database>?sslmode=require'
$env:POSTGRES_STAGING_IMPORT_SOURCE = 'C:\approved\snapshots\prospect-radar-2a.sqlite'

# Verify and roll back.
npm run postgres:import-2a -- --dry-run

# Commit after reviewing the report.
npm run postgres:import-2a
```

`--source <path>` overrides the environment path. The JSON report contains
source and target counts for the six mapped groups, preserved/assigned ID totals,
alias and collision totals, per-group SHA-256 digests, and verification flags.
A dry run inserts into the import transaction, verifies and then rolls back.
Re-running the same snapshot is safe and must reuse the same target IDs.

This is an initial-load path, not a synchronization path. Before a re-import,
each existing target row must still equal the snapshot, including its
PostgreSQL update timestamp. Any difference aborts the whole transaction rather
than overwriting the PostgreSQL change. To import a newer snapshot, create a
clean staging branch under the data-handling authorization; do not bypass the
guard with manual edits.

If a report shows an identity conflict, ambiguous reference, missing relationship
or digest mismatch, stop. Resolve the source or source account first; do not edit
target rows or merge accounts by hand. Restore a clean staging copy before
retrying.

## Run the staging app

```powershell
$env:POSTGRES_STAGING_ENABLED = 'true'
$env:POSTGRES_STAGING_DATABASE_URL = 'postgresql://<app-role>:<password>@<staging-host>/<database>?sslmode=require'
npm run dev
```

Sign in at `/stage/login` using the legacy username and retained password. Open
`/stage/workspace`, then **Open profile and tracks**. The profile page lets the
owner edit the profile, add and decide facts, resume or finish onboarding, and
edit or activate tracks. Imported discovery/career/client/project preferences
are preserved; existing scoring weights and search strategy are kept when the
owner saves preferences.

The stage browser journey uses the same paths and verifies that no provider
request is made. It is intentionally separate from the SQLite browser suite.

## Local verification

Use a disposable PostgreSQL database. On a local cluster with trust
authentication, a test database and the migration path can be created without
production credentials.

```powershell
$env:TEST_DATABASE_URL = 'postgresql://postgres@127.0.0.1:<port>/<disposable-database>'
npm run typecheck
npm test
npm run build
```

The PostgreSQL integration tests cover:

- fresh `0001` + `0002` migration and a `0001`-only schema upgraded to `0002`;
- concurrent migration runs and checksum rejection;
- composite tenant foreign-key rejection for a cross-workspace fact and track;
- dry-run rollback, counts/keys/digests, canonical preservation, collision
  reassignment, scoped aliases, re-import idempotency, username-only login,
  duplicate identity rollback and missing-relationship rejection;
- real stage route handlers for session, CSRF, cross-workspace rejection,
  profile version conflicts, fact decisions, onboarding completion rules and
  track activation with preserved weights.

The post-import browser journey is seeded into a separate disposable database.
The seed command resets the **entire `public` schema in that dedicated local
database**, so never use it against a shared or production database. Its database
name must start with `pr_e2e_`, its host must be loopback and
`POSTGRES_STAGING_ENABLED` must be `true`.

```powershell
$env:POSTGRES_STAGING_ENABLED = 'true'
$env:POSTGRES_STAGING_DATABASE_URL = 'postgresql://postgres@127.0.0.1:<port>/pr_e2e_2a'
npm run postgres:seed-2a-e2e

$env:POSTGRES_STAGE_E2E_USERNAME = 'legacy-e2e-owner'
$env:POSTGRES_STAGE_E2E_PASSWORD = 'Legacy-E2E-staging-password-42'
npx playwright test tests/e2e/postgres-stage-profile.spec.ts

npm run postgres:cleanup-2a-e2e
```

Clear the E2E credentials after use. Without the E2E environment variables the
browser spec is skipped, so it does not alter the ordinary SQLite end-to-end
suite.

## Rollback and cleanup

- Disable the stage gate and stop the staging web process. No production route
  depends on batch 2A.
- To abandon the local rehearsal, drop the disposable database or remove the
  disposable local cluster. `npm run postgres:cleanup-2a-e2e` resets only a
  dedicated `pr_e2e_*` local database.
- There are no down migrations. To reverse a staging import, restore the
  disposable staging branch or recreate it and rerun migrations and the
  approved import. Do not attempt to copy PostgreSQL rows back into SQLite.
- Batch 2B must not begin until the written 2A acceptance is recorded. Slice 2
  is not complete at this checkpoint.
