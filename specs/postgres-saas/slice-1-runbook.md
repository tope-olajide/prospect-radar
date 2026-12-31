> **Historical record (PostgreSQL cutover planning).** The cutover and SQLite removal are complete. `POSTGRES_STAGING_ENABLED`, SQLite imports and the `/api/stage/*` API described in this record no longer exist. PostgreSQL is the only active database. These documents are not current runbooks. See [README](../../README.md) and [docs/sqlite-removal.md](../../docs/sqlite-removal.md).

# Slice 1 runbook — PostgreSQL staging auth and workspace settings

Status: implemented for PM review. This is a staging-only path; the public
application still uses SQLite.

## Hard boundaries

- Keep `POSTGRES_STAGING_ENABLED` unset or `false` in production.
- Do not enable public registration. There is no signup, reset or email
  delivery path.
- The staging bootstrap is an operator command, never an application startup
  action. It cannot replace an existing account.
- Do not point the public service at PostgreSQL before the production cutover
  gate in Slice 11.
- Use synthetic staging data only. No production export is needed or allowed
  for this slice.
- No live Gemini, Box, mailing or scheduling call is part of this slice.

## Configuration

| Variable | Used by | Purpose |
| --- | --- | --- |
| `POSTGRES_STAGING_ENABLED` | Web app and operator bootstrap | Must be exactly `true` to expose `/stage` or run the bootstrap. |
| `POSTGRES_STAGING_DATABASE_URL` | Web app | Runtime connection for the least-privilege app role. |
| `POSTGRES_STAGING_MIGRATION_URL` | Migrate command and bootstrap | Operator-only migration credential. |
| `POSTGRES_STAGING_BOOTSTRAP_DATABASE_URL` | Bootstrap command | Optional separate bootstrap credential; falls back to the migration URL. |
| `POSTGRES_STAGING_BOOTSTRAP_EMAIL` | Bootstrap command | Verified owner email. |
| `POSTGRES_STAGING_BOOTSTRAP_USERNAME` | Bootstrap command | Optional unique legacy-style username. |
| `POSTGRES_STAGING_BOOTSTRAP_PASSWORD` | Bootstrap command | Operator-chosen password, minimum 12 characters. Never commit or print it. |
| `POSTGRES_STAGING_BOOTSTRAP_WORKSPACE` | Bootstrap command | Initial private workspace display name. |
| `TRUSTED_PROXY` | Existing web app configuration | Set to `true` only when requests arrive through a trusted proxy. Without it, forwarded client IP headers are not trusted for throttling. |
| `TEST_DATABASE_URL` | PostgreSQL tests | Test-only connection to a disposable database. |
| `POSTGRES_STAGING_TEST_SCHEMA` | PostgreSQL tests | Test-only schema selector. Read only when `NODE_ENV=test`. Never set it in a deployment. |

The PostgreSQL pool rejects a URL that does not use TLS when the database host
is not local. Use a dedicated Neon branch for staging; do not reuse the
production branch or its credentials.

## Apply the baseline migration

```powershell
$env:POSTGRES_STAGING_ENABLED = 'true'
$env:POSTGRES_STAGING_MIGRATION_URL = 'postgresql://<migration-role>:<password>@<staging-host>/<database>?sslmode=require'
npm run postgres:migrate
```

The command takes one transaction-scoped advisory lock, applies pending SQL in
order, and records each file's SHA-256 checksum in `postgres_migrations`.
Rerunning it is a no-op. If an already-applied file's checksum differs, it
fails without applying anything. Never edit an applied migration; add a new
one.

## Create the single staging owner

Run once against the migrated branch:

```powershell
$env:POSTGRES_STAGING_ENABLED = 'true'
$env:POSTGRES_STAGING_MIGRATION_URL = 'postgresql://<migration-role>:<password>@<staging-host>/<database>?sslmode=require'
$env:POSTGRES_STAGING_BOOTSTRAP_EMAIL = 'owner@example.test'
$env:POSTGRES_STAGING_BOOTSTRAP_USERNAME = 'staging-owner'
$env:POSTGRES_STAGING_BOOTSTRAP_PASSWORD = '<operator-generated-secret>'
$env:POSTGRES_STAGING_BOOTSTRAP_WORKSPACE = 'Staging workspace'
npm run postgres:bootstrap-owner
```

The command creates one verified owner and one private workspace. A duplicate
identity fails and is never used to change a password. The CLI prints only the
new workspace ID; it does not print the password, hash, URL or session token.
Clear the bootstrap variables after use.

## Run the staging app

Set the runtime URL and enable the gate, then start the normal web process:

```powershell
$env:POSTGRES_STAGING_ENABLED = 'true'
$env:POSTGRES_STAGING_DATABASE_URL = 'postgresql://<app-role>:<password>@<staging-host>/<database>?sslmode=require'
npm run dev
```

Open `/stage/login`, sign in, and land on `/stage/workspace`. The only visible
controls are the display-name field, its save action and sign out. Requests to
`/stage` and `/api/stage/*` return 404 whenever the gate is off. A direct open
of either page without a valid session redirects to `/stage/login`.

The stage cookies are deliberately separate from the legacy SQLite cookies:
`pr_pg_session` (hashed in the database) and `pr_pg_csrf`.

## Verification

On a disposable PostgreSQL database:

```powershell
$env:TEST_DATABASE_URL = 'postgresql://postgres@127.0.0.1:<port>/<disposable-database>'
npm test -- tests/integration/postgres-migrations.test.ts tests/integration/postgres-auth.test.ts
npm run typecheck
npm run build
```

For the browser journey, use the staging server and a synthetic owner:

```powershell
$env:POSTGRES_STAGE_E2E_EMAIL = 'owner@example.test'
$env:POSTGRES_STAGE_E2E_PASSWORD = '<same synthetic password>'
npx playwright test tests/e2e/postgres-stage.spec.ts
```

The browser spec skips when those two variables are absent, so it does not
change the existing SQLite end-to-end suite. With them set, it verifies sign
in, rename, reload, an independent second session, sign out and absence of the
entered password from the HTML.

## Rollback and cleanup

This slice has no production data. For staging, disable the gate, stop the
staging app and recycle only its disposable Neon branch. To remove the local
test fixture, drop its test database or delete the disposable cluster. Do not
attempt to restore production SQLite over a PostgreSQL database.

The migration runner has no down migrations. To undo a staging change, reset
the disposable branch and recreate the one synthetic owner. Application code
can be rolled back independently by deploying the previous commit with the
staging gate disabled.
