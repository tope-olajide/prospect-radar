# SQLite removal record

Date: 2026-12-31

The PostgreSQL-only migration is complete. PostgreSQL is the only application database and there is no fallback or runtime selector. This record documents what was removed so the application does not accidentally reintroduce a second persistence path.

## Removed runtime and dependencies

- `better-sqlite3` and `@types/better-sqlite3` were removed from the package manifest.
- SQLite connectivity, schema, migrations, auth/session storage, worker leases, seeds and runtime selection were removed.
- `POSTGRES_STAGING_ENABLED` was removed as a runtime switch. The Pg app, worker, health route and operator scripts no longer inspect it.
- The SQLite-only deployment and backup tooling was removed.
- Legacy SQLite implementation modules were replaced by pure shared helpers where the PostgreSQL app still needed the same behavior (notification links, request security, URL handling and legacy ID aliases).

## Removed scripts and compatibility tests

The following script families were retired: SQLite migration/seed/backup helpers; PostgreSQL ETL import/export helpers; historical 2A/2B staging smoke and snapshot scripts; and tests that only exercised the removed SQLite app or the old `/api/stage/*` compatibility API.

The package scripts for those flows were removed at the same time. Their historical acceptance documents remain under `specs/postgres-saas/` for audit purposes but are not runnable instructions.

## Canonical application surface

- Customer pages: `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/verify-email`, `/resend-verification`, `/unsubscribe`.
- Workspace: `/workspace`, `/workspace/profile`, `/workspace/evidence`, `/workspace/radar`, `/workspace/pipeline`, `/workspace/growth`, `/workspace/preparation`, `/workspace/approvals`, `/workspace/jobs`, `/workspace/records`, `/workspace/box`, `/workspace/notifications`, `/workspace/settings`, `/workspace/opportunities/[id]`.
- Platform admin: `/admin`, `/admin/login`.
- Legacy `/stage/*` page addresses redirect to the corresponding canonical page. They do not expose a second database implementation.

## PostgreSQL guarantees retained

- Tenant-scoped transactions with forced row-level security.
- Separate least-privilege application/worker roles and owner-only migration credentials.
- Versioned PostgreSQL migrations.
- Audit logging, CSRF checks, session separation and platform-admin MFA.
- Advisory production data and historical backups were not deleted.

## Verification after removal

The local verification run used a PostgreSQL test database with no SQLite fallback:

- typecheck passed;
- the full unit/integration suite passed;
- the production build passed;
- the browser flow exercised auth, profile facts, document creation/save/approval, all Field Desk pages, the legacy redirect and the command palette;
- repository searches found no active SQLite dependency, import, database URL or runtime switch. Remaining legacy wording is confined to historical documents and third-party optional peer metadata in the lockfile.
