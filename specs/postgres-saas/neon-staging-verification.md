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
- `pr_runtime`: used by the web app; it may read/write application rows but
  must not own tables, create schemas or receive the Neon API key.

After the migration has created the tables, the migration role grants runtime
DML and sets default privileges for later migrations. Example SQL, to be run by
the operator only after checking the actual role names:

```sql
GRANT CONNECT ON DATABASE <staging_database> TO pr_runtime;
GRANT USAGE ON SCHEMA public TO pr_runtime;
REVOKE CREATE ON SCHEMA public FROM pr_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO pr_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO pr_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO pr_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO pr_runtime;
```

Before proceeding, confirm from the two connection URLs that `current_user` is
different for migration and runtime, and confirm the runtime role cannot create
a schema. Record the role names and the verification result; do not record the
secrets.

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

## 5. Evidence and cleanup

Record:

- Neon project/branch identifiers and approved purpose (not production).
- The fact that migration and runtime `current_user` values differ and the
  runtime role lacks schema creation.
- Migration apply/no-op output, the synthetic bootstrap result and the Slice 1
  browser result.
- The 2A import report, the 2A browser result, the screenshot location and the
  provider-disabled check.
- Any limitation actually observed.

After the recorded window, a named operator stops the staging app, revokes the
staging credentials, deletes the dedicated branch and verifies it is not
reachable. Record the deletion and Neon's residual history period. Never use a
staging deletion command on the production project/branch.

## Current state

No branch, role, secret, production copy or Neon API key was created or used
for the local checkpoint. This section must remain unexecuted until the operator
authorizes it.
