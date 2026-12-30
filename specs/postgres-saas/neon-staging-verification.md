# Authorized Neon staging verification — Slice 1 and batch 2A

Status: **not executed. Awaiting operator authorization for a dedicated Neon
branch, a migration/owner role and a runtime role.** This procedure must not be
run against the production project/branch. Production stays on SQLite.

The local PostgreSQL 16 evidence is not a substitute for this check. Do not
start batch 2B while this procedure is outstanding.

## Entry conditions

- [ ] D1, D5 transition, D2, D10 and D12 are approved in the
  [decision record](checkpoint-decisions.md).
- [ ] The operator has authorized a dedicated Neon staging branch and named the
  people with access.
- [ ] The branch has separate migration/owner and runtime roles with separate
  connection secrets.
- [ ] The PM has accepted the local 2A evidence and the re-import guard.
- [ ] Use synthetic data only for this verification. Any production-derived data
  requires the separate [staging policy](staging-data-handling.md) authorization.

Do not place connection strings, passwords or Neon API keys in chat, shell
history, reports or committed files. Use the deployment/operator secret store
and clear temporary environment variables after each command.

## 1. Prepare the branch and roles

A named operator creates one dedicated Neon branch from an empty/synthetic
source. It must not be the production branch. The operator then creates:

- `pr_migrator`: owns the schema and runs migrations, bootstrap and import.
- `pr_runtime`: used by the web app; it receives only the explicit application
  table privileges below. It must not own tables, create schemas or receive the
  Neon API key.

As the Neon database owner, grant the runtime role `CONNECT` on the database.
Keep both connection URLs server-only in the approved secret store; neither may
be a `NEXT_PUBLIC_` value or be exposed to the browser.

After the migration has created the tables, run
[the runtime-role grant script](neon-runtime-role-grants.sql) with the migration
role. It replaces any previous runtime table grants, has no blanket default
privileges, denies `postgres_migrations` entirely and gives `legacy_aliases`
only the read permission required to resolve imported evidence references.
Then run [the runtime-role check](neon-runtime-role-check.sql) and confirm:

- no expected-requirement rows are missing;
- no unexpected privilege rows are returned;
- `can_read_migrations` and `can_create_in_public` are `false`;
- all three alias-write columns are `false`.

Future application tables need an explicit reviewed grant addition. Do not add
default privileges to make them appear automatically.

Before proceeding, confirm from the two connection URLs that `current_user` is
different for migration and runtime, and keep the check output as evidence. Do
not record the secrets.

## 2. Apply the baseline with the migration role

```powershell
$env:POSTGRES_STAGING_ENABLED = 'true'
$env:POSTGRES_STAGING_MIGRATION_URL = 'postgresql://<pr_migrator>:<secret>@<branch-host>/<database>?sslmode=require'
npm run postgres:migrate
```

Run it a second time and confirm no pending migration is applied. The first run
must apply `0001` and `0002`; the rerun must be a no-op.

## 3. Verify Slice 1 with the runtime role

Create one synthetic owner through the operator-only bootstrap command, using
the migration URL:

```powershell
$env:POSTGRES_STAGING_ENABLED = 'true'
$env:POSTGRES_STAGING_MIGRATION_URL = 'postgresql://<pr_migrator>:<secret>@<branch-host>/<database>?sslmode=require'
$env:POSTGRES_STAGING_BOOTSTRAP_EMAIL = 'slice1-owner@example.test'
$env:POSTGRES_STAGING_BOOTSTRAP_USERNAME = 'slice1-owner'
$env:POSTGRES_STAGING_BOOTSTRAP_PASSWORD = '<operator-chosen-staging-secret>'
$env:POSTGRES_STAGING_BOOTSTRAP_WORKSPACE = 'Slice 1 Neon verification'
npm run postgres:bootstrap-owner
```

Start the staging web app with the **runtime** connection URL and the gate set
to exactly `true`:

```powershell
$env:POSTGRES_STAGING_ENABLED = 'true'
$env:POSTGRES_STAGING_DATABASE_URL = 'postgresql://<pr_runtime>:<secret>@<branch-host>/<database>?sslmode=require'
npm run dev
```

Run the Slice 1 browser journey against that server:

```powershell
$env:POSTGRES_STAGE_E2E_EMAIL = 'slice1-owner@example.test'
$env:POSTGRES_STAGE_E2E_PASSWORD = '<same synthetic password>'
npx playwright test tests/e2e/postgres-stage.spec.ts
```

The journey verifies sign-in, a workspace rename, reload, a second session,
sign-out and that the password is absent from the page HTML. Capture its result
and a screenshot; clear all bootstrap/E2E secrets afterwards.

## 4. Import and verify batch 2A

Use an approved **synthetic** 2A snapshot. The local fixture must not be replaced
with a production export for this step without the D12 authorization. Generate
one locally without connecting to any database:

```powershell
npm run postgres:snapshot-2a-e2e -- --path '<new-approved-synthetic-2a.sqlite>'
```

The command refuses to overwrite an existing file and prints the synthetic
owner/password and the snapshot path. Do not use it for customer data. Then run
the import with the migration URL:

```powershell
$env:POSTGRES_STAGING_ENABLED = 'true'
$env:POSTGRES_STAGING_MIGRATION_URL = 'postgresql://<pr_migrator>:<secret>@<branch-host>/<database>?sslmode=require'
$env:POSTGRES_STAGING_IMPORT_SOURCE = '<same synthetic 2A snapshot path>'
npm run postgres:import-2a -- --dry-run
npm run postgres:import-2a
```

Record the report's counts, identifier totals and digests in the approved
evidence location. Confirm that the dry run made no target rows and that the
real import verified.

Use the runtime role for the app and the imported synthetic owner for the
profile journey:

```powershell
$env:POSTGRES_STAGING_ENABLED = 'true'
$env:POSTGRES_STAGING_DATABASE_URL = 'postgresql://<pr_runtime>:<secret>@<branch-host>/<database>?sslmode=require'
$env:POSTGRES_STAGE_E2E_USERNAME = '<synthetic imported owner username>'
$env:POSTGRES_STAGE_E2E_PASSWORD = '<synthetic password>'
npx playwright test tests/e2e/postgres-stage-profile.spec.ts
```

Confirm that the profile, legacy evidence reference, fact decision, track,
onboarding completion, reload and provider-request checks all pass. A re-import
after the browser journey must fail because the journey intentionally edits
PostgreSQL rows; that is the drift guard working, not a failure to fix.

## 5. Neon result record

Fill this table only from real, authorized execution on the dedicated staging
branch. Do not copy local results into these rows.

| Required result | Result | Evidence to attach |
| --- | --- | --- |
| Neon project/branch identifier and approved purpose | Pending | Branch identity and confirmation it is not production |
| Migration role run: `0001` and `0002` applied; rerun no-op | Pending | Apply/no-op output and migration `current_user` |
| Runtime role check: required grants present; forbidden records denied; no schema creation | Pending | Output of [the role check](neon-runtime-role-check.sql) and runtime `current_user` |
| Synthetic Slice 1 authentication and workspace browser journey | Pending | Bootstrap confirmation, Playwright result and screenshot |
| Synthetic 2A import and verification | Pending | Dry-run and import report counts, identifiers and digests |
| Synthetic 2A profile/tracks browser journey | Pending | Playwright result, screenshot and provider-disabled check |
| Fresh or fresh-branch cleanup | Pending | Stop, revoke, delete and residual history record |

Also record any limitation actually observed. Never record connection strings,
password hashes, source customer content or the Neon API key in this table.

After the recorded window, a named operator stops the staging app, revokes the
staging credentials, deletes the dedicated branch and verifies it is not
reachable. Record the deletion and Neon's residual history period. Never use a
staging deletion command on the production project/branch.

## Current state

No Neon branch, Neon role, secret, production copy or Neon API key was created
or used for this verification. The runtime grants and result record are prepared
but the procedure remains unexecuted until the operator authorizes the branch
and separate roles.
