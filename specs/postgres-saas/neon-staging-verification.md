> **Historical record (PostgreSQL cutover planning).** The cutover and SQLite removal are complete. `POSTGRES_STAGING_ENABLED`, SQLite imports and the `/api/stage/*` API described in this record no longer exist. PostgreSQL is the only active database. These documents are not current runbooks. See [README](../../README.md) and [docs/sqlite-removal.md](../../docs/sqlite-removal.md).

# Authorized Neon staging verification — Slice 1 and batch 2A

Status: **Executed on 2026-12-30 against the authorized dedicated Neon staging
branch; final PM acceptance is pending.** Production stayed on SQLite and batch
2B has not started. The branch and staging credentials were deleted after the
recorded window.

The local PostgreSQL 16 evidence was not a substitute for this check. The
verification used only synthetic data and left the production project/branch
unchanged.

## Entry conditions

- [x] D1, D5 transition, D2, D10 and D12 are approved in the
  [decision record](checkpoint-decisions.md).
- [x] The operator authorized a dedicated Neon staging branch in this session
  and approved the fallback below after the managed organization refused a new
  project. Access was limited to the operator and the executing assistant.
- [x] The branch had separate migration/owner and runtime roles with separate
  connection secrets.
- [x] The PM accepted the local 2A evidence and the re-import guard.
- [x] Only synthetic data was used for this verification. Any production-derived
  data would have required the separate
  [staging policy](staging-data-handling.md) authorization.

## Authorized environment — executed 2026-12-30

Neon refused creation of a new project in the Vercel-managed organization with
`action restricted; reason:"organization is managed by Vercel"`. The operator
approved the documented fallback: a dedicated child branch in the existing
`fauxshield` project (`dry-glitter-27281420`, Free plan). The branch was
`prospect-radar-staging` (`br-little-art-avq0pbb0`), parent `main`, with endpoint
`ep-purple-tree-avzdbg8v` and database `prospect_radar_staging`. The migration
and runtime roles were `pr_migrator` and `pr_runtime`. The branch was deleted
after verification; the project and its `main` branch were not changed.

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

Neon API-created roles inherited `neon_superuser`, `CREATEROLE`, `CREATEDB` and
`BYPASSRLS`, so the first runtime-role matrix failed. The API-created
`pr_runtime` was deleted through the Neon API and recreated by SQL from
`pr_migrator` with `LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE
NOBYPASSRLS`. The SQL-created role had no `neon_superuser` membership and passed
the matrix. Create this runtime role through SQL, not the Neon role API.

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
must apply `0001` and `0002`; the rerun must be a no-op. **Executed:** `0001` and
`0002` applied as `pr_migrator`; the rerun reported “PostgreSQL migrations
already applied; no changes.”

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
npm run dev -- -p 3100
```

Run the Slice 1 browser journey against that server with the staging-only
Playwright configuration:

```powershell
$env:POSTGRES_STAGE_E2E_EMAIL = 'slice1-owner@example.test'
$env:POSTGRES_STAGE_E2E_PASSWORD = '<same synthetic password>'
npx playwright test tests/e2e/postgres-stage.spec.ts --config=playwright.neon-staging.config.ts
```

Use `localhost`, not `127.0.0.1`, for the Next.js dev origin. During the first
attempt the blocked dev hydration caused the unhydrated form to submit the
synthetic password in a GET query. The synthetic credential was rotated after
that attempt; the final journey used `localhost` and passed. The application
still needs a no-JavaScript-safe login form before a public staging login is
exposed.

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
npx playwright test tests/e2e/postgres-stage-profile.spec.ts --config=playwright.neon-staging.config.ts
```

The staging configuration sets a 180-second test timeout. The default 30-second
timeout expired while the Neon-backed operations were still completing; the
same journey passed in 51.7 seconds with the longer budget.

Confirm that the profile, legacy evidence reference, fact decision, track,
onboarding completion, reload and provider-request checks all pass. A re-import
after the browser journey must fail because the journey intentionally edits
PostgreSQL rows; that is the drift guard working, not a failure to fix.

## 5. Neon result record

All results below came from the dedicated staging branch, not from the local
PostgreSQL evidence.

| Required result | Result | Evidence |
| --- | --- | --- |
| Neon project/branch identifier and approved purpose | **Complete.** `fauxshield` project, `prospect-radar-staging` branch, endpoint and `prospect_radar_staging` database in the authorized Free-plan fallback; not production. Deleted after verification. | Branch metadata above; post-delete lookup returned `404`. |
| Migration role run: `0001` and `0002` applied; rerun no-op | **Complete.** Applied as `pr_migrator`; rerun reported no changes. | Migration command output. |
| Runtime role check | **Complete.** Missing and unexpected privileges were both empty. Runtime `current_user=pr_runtime`, `is_superuser=false`, `is_neon_superuser=false`, `can_read_migrations=false`. | Output of [the role check](neon-runtime-role-check.sql); all five forbidden-access flags were `false`. |
| Synthetic Slice 1 authentication and workspace browser journey | **Complete.** Operator-only bootstrap and Playwright journey passed, including reload, second session, sign-out protection and password absence. | `screenshots/slice1-staging-workspace-settings.png`; Playwright result. |
| Synthetic 2A import and verification | **Complete.** Dry run verified and left committed counts unchanged. Real import verified; passwords verified. | Counts, identifiers and digests below. |
| Synthetic 2A profile/tracks browser journey | **Complete.** Playwright passed in 51.7 seconds with a 180-second budget; the provider request list was empty. | `screenshots/slice2a-staging-profile-tracks.png`; Playwright result. |
| Fresh or fresh-branch cleanup | **Complete.** Staging app stopped; branch, endpoint, database and roles deleted; local staging secrets and synthetic snapshot removed. | Delete status `200`; post-delete branch lookup `404`. |

### Synthetic 2A evidence

The import report scoped to the imported workspace showed one workspace, owner,
profile, fact, onboarding state and track in both source and target. The
independent committed-row check after the dry run was `1/1/0/0/0/0`; after the
real import it was `2/2/1/1/1/1` (the first workspace/owner is the Slice 1
fixture). Identifiers: `preserved=2`, `assigned=3`, `aliasesCreated=5`,
`collisions=0`; `passwordsVerified=true`.

Final import digests:

- `workspaces`: `2cadb94be7dabd06d693a4f33f764e4cabc019254719ea24f27897193bad50af`
- `owners`: `19287cfdbe599f24eccb51606854ec1d1fe353017fc880b0fa62160f9813fe50`
- `profiles`: `6edfb0eb3b7db3d29ffa7597550e4de959306279393a67c719efeeb4861f4c0b`
- `profileFacts`: `90896c6dd1cda3a0e440eaf60691a8aa6f29b573bff0ce8c9664de925a62f17e`
- `onboardingStates`: `f9fe1617d0153b515592ff34a5f1e4d3aca50e307ad938141351c9b9ada5f6c3`
- `tracks`: `344d0d9861b80515a32e1a82a47194132f16912bbc2ed25b700cdf1dd94820b7`

The post-journey re-import was rejected with exit code 1: “Slice 2A import
failed: A target profile has changed since import; refusing to overwrite it”.
That is the drift guard working as intended.

### Limitations and follow-ups

- Neon API-created roles were over-privileged; the runtime role was recreated
  through SQL as described in step 1.
- The default 30-second Playwright timeout was too short for Neon latency. The
  staging-only configuration uses 180 seconds.
- The unhydrated Next.js form on a blocked `127.0.0.1` origin submitted a
  synthetic password in a GET URL. The credential was rotated immediately; the
  login form still needs a no-JavaScript-safe submission path before any public
  staging login exposure.
- Neon's Free plan documented a six-hour history window at verification time.
  The deleted branch's residual recoverable history ends within that window; see
  [Neon's history-window documentation](https://neon.com/docs/postgres/backup-restore/history-window).

## Final state

The staging branch and its credentials no longer exist. Production remained on
SQLite. Batch 2A is verified on Neon but final PM acceptance is still pending;
batch 2B must not start until that decision is recorded.
