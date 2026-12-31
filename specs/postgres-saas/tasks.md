> **Historical record (PostgreSQL cutover planning).** The cutover and SQLite removal are complete. `POSTGRES_STAGING_ENABLED`, SQLite imports and the `/api/stage/*` API described in this record no longer exist. PostgreSQL is the only active database. These documents are not current runbooks. See [README](../../README.md) and [docs/sqlite-removal.md](../../docs/sqlite-removal.md).

# Prospect Radar SaaS — approved PostgreSQL and multi-tenant implementation plan

**Status:** Approved and in progress. Slice 1 and batch 2A are accepted after the authorized Neon staging verification passed. Batch 2B was accepted by the PM, closing Slice 2. Slice 3 is implemented and locally verified, awaiting PM acceptance. Slices 4 and 5 are implemented and locally verified, awaiting PM acceptance. Slices 6 and 7 are implemented and locally verified, awaiting PM acceptance; production registration remains disabled.

**Date:** 2026-12-30
**Baseline:** `main` @ `2c8ca85edac8`
**Inputs:** the approved Hack-mas design, the current repository implementation, and the PM product-direction brief.
**Neon connector check:** the Fly Neon connector was used for the authorized Slice 1/2A staging verification. A dedicated branch in the existing Vercel-managed `fauxshield` project was created, verified and deleted. New project creation was refused by the Vercel-managed organization. Application queries still need a least-privilege server-side PostgreSQL connection URL; no staging credential was retained.

## How to use this plan

- This is a proposal for review. Nothing in it is implemented or accepted.
- Work proceeds one slice at a time. Each slice is delivered as a working vertical capability, then reported with its commit, tests, typecheck, build, limitations, and tenant-isolation evidence before the next slice starts.
- Old SQLite tests are regression evidence only. They do not prove PostgreSQL or SaaS acceptance.
- No new feature may be built on SQLite after approval.
- The current public Hack-mas deployment remains on SQLite during staging work. The production cutover is a controlled step in Slice 11, once the Postgres-backed SaaS has passed the preceding gates.
- **Revision status:** incorporated the PM's corrections. Decisions in section 2 are pending; nothing is approved by silence. Public registration is not enabled in production by the Slice 3 deliverable, the security gate in Slice 4, or the later feature gates.

## 1. Recommended approval summary

| Slice | Deliverable | Primary gate |
|---|---|---|
| 1 | PostgreSQL foundation and a working authenticated workspace journey | An operator-provisioned staging user signs in, sees their own workspace and settings, and signs out through the Postgres-backed app; production is untouched |
| 2 | Migrate remaining existing data domains with verified import and parity, in checkpoints 2A and 2B | Each checkpoint gets verified counts, keys, relationships, digests and parity evidence; 2B starts only after PM acceptance of 2A |
| 3 | Self-service registration and automatic private workspace provisioning | Registration, email ownership verification, private workspace creation and recovery work in staging; production registration stays disabled |
| 4 | Complete tenant isolation and security release gate | Application checks, non-owner RLS roles, composite tenant foreign keys, pool cleanup and cross-tenant tests pass for all delivered domains |
| 5 | Independent profile and onboarding | Each customer completes onboarding without seeing or changing another customer's profile; manual entry works while Gemini stays disabled |
| 6 | Independent track settings | Each customer configures Career, Client Acquisition and Projects independently; no schedules are started |
| 7 | Customer-specific Box authorization and evidence isolation | Only a workspace's own authorized Box connection can read or write its evidence |
| 8 | Authorized Gemini processing and per-workspace budgets | Consent, budget reservation, attribution and blocking at the workspace limit pass; live calls require separate authorization |
| 9 | Tenant-aware automation and notifications | A/B jobs run for the right workspace, cannot read or update the other's data, and email delivery is limited to verified addresses |
| 10 | Platform administration and operational controls | The platform owner can operate the service without entering tenant content or impersonating customers |
| 11 | Production deployment, recovery rehearsal, controlled cutover and public-launch enablement | Cutover, post-write recovery and restore drills pass; only then may an operator separately enable public registration and approved live providers |

**Sequence refinements:** Slice 1 is intentionally narrow: it establishes the Postgres path for identity, sessions and workspace settings, not the whole application. Slice 2 is delivered as two independently reviewed checkpoints: 2A (workspace and preference data) and 2B (evidence, opportunities and job state). Batch 2B starts only after PM acceptance of 2A. Registration is built and tested in staging in Slice 3. The Slice 4 security gate does not open production sign-up; Box, Gemini, jobs and notifications get their own gates in Slices 7–9. A production cutover in Slice 11 and public signup enablement are separate approvals.

## 2. Decisions requested from the PM

**These decisions are not approved and do not apply by default.** Each recommendation below needs explicit PM approval in the approval record. A slice that depends on an unapproved decision is not started. Approval of the plan does not imply approval of a listed recommendation unless the approval record says so.

| ID | Decision | Proposed recommendation | Status |
|---|---|---|---|
| D1 | Login identity | New accounts use email and password. Legacy usernames remain valid during transition; an authenticated legacy user can claim an email only after verifying it. No account is linked by a matching email or username. | **Approved 2026-12-30** |
| D2 | Neon ownership and runtime credentials | The platform owns one Neon project. Fly Neon connector holds the API key. The app receives a least-privilege database URL as a server-only secret; it is never sent to a browser. | **Approved 2026-12-30**; the checkpoint record's separate migration/runtime role model applies to this verification |
| D3 | Customer Box authorization | Tenant data uses per-customer Box OAuth. The existing shared Fly Box connector cannot meet customer isolation and must not be used for tenant files. Requires a Box developer app. | **Pending explicit approval** |
| D4 | Shared provider credentials | Tavily, Gemini and Resend remain platform-level credentials with per-workspace limits/usage. Customer-supplied provider keys are out of scope for the first release. | **Pending explicit approval** |
| D5 | Email ownership and verification | Require a verified email before workspace access. Until verified, the user can only see a verification screen, resend verification, sign out or begin recovery. A private workspace may be provisioned, but its content and integrations remain inaccessible. Live verification requires Resend or an approved equivalent. | **Approved 2026-12-30** with the documented legacy-username staging transition |
| D6 | Tenant enforcement | Both application-level workspace scoping and PostgreSQL RLS must be present. The application role is non-owner and cannot bypass RLS. | **Pending explicit approval** |
| D7 | Cutover, rollback and retention | After the first production Postgres write, restoring the old SQLite snapshot is not an allowed rollback. Recovery keeps Postgres and uses a compatible app rollback or point-in-time restore. Returning to SQLite requires reconciliation under a separate approval. Proposed targets: RPO no more than 5 minutes, RTO no more than 60 minutes, and a 30-day compatibility window; each requires approval and is subject to the Neon plan. | **Pending explicit approval** |
| D8 | Platform-admin bootstrap | Initial platform admin is created by an operator-only command. The API cannot promote itself to platform admin. The admin policy (MFA, support access and audit) must be approved before Slice 10. | **Pending explicit approval** |
| D9 | Budget defaults | Per-workspace limits are configured by the platform owner. Budget unit, period, defaults and spend approval are required before Slice 8; no live Gemini spend is authorized by this plan. | **Pending explicit approval** |
| D10 | Database driver | Use a normal PostgreSQL pool over TLS for the always-on Sprite service and worker. A Neon serverless/HTTP driver is only reconsidered if the hosting model changes. | **Approved 2026-12-30** |
| D11 | Production activation | Staging acceptance, production cutover and public signup enablement are separate operator-approved actions. Slice 11 requires an approved list of publicly exposed features and verification status for each provider. | **Pending explicit approval** |
| D12 | Staging data handling | Use synthetic data for routine work; use production-derived data only for import/recovery rehearsal, with named access, separate credentials and a short retention. Proposed limits are in Section 7. | **Approved 2026-12-30**; synthetic data only for this verification |

### Email verification, unverified-account permissions and recovery

The following applies if D5 is approved as recommended:

- Registration creates the account and a private workspace in one transaction. The workspace is inaccessible until email ownership is verified. The pending user can sign in only to the verification page, request another verification link, sign out or start recovery. They cannot open onboarding, edit the profile, connect Box, call Gemini, create jobs, receive notification emails or invite others.
- Verification links are single-use, stored only as hashes, expire, are rate-limited and are invalidated by a newer link. A successful verification is recorded on the user and unlocks the workspace. Failed or expired links do not reveal whether an account exists.
- An unverified workspace may be retained for a limited period pending approval. It is never exposed to another tenant and never used for production jobs.
- Password recovery is available only through an email that has been verified on that account. Reset tokens are single-use and hashed, expire, and revoke existing sessions after a successful reset. Recovery responses are generic to prevent account enumeration.
- A legacy username-only account cannot self-recover by email until its owner signs in and verifies an email. A lost legacy password requires the audited operator recovery procedure described below; username knowledge alone is never proof of ownership.
- Resend or an approved equivalent is a launch dependency for public registration. If delivery is unavailable or unverified, production signup stays disabled. Staging tests may use an inspected test delivery sink, clearly labelled as a mock.

### Legacy-account migration and identity-linking safeguards

- `owner_credentials` rows become users with their existing usernames and password hashes. An email is **not** invented from a username, even when the username looks like an email. A missing email remains missing and verification status is false.
- The migration creates a workspace membership for the legacy owner. It does not merge, split or reassign workspaces silently.
- Usernames remain unique under a normalised key. Duplicate usernames, conflicting identity fields and a password hash that cannot be verified halt the migration with a report; an operator resolves them manually. No automatic merge is permitted.
- An email is attached only inside an authenticated session after the user proves control of that address. If the address is already attached to another account, the user sees an audited support path; no automatic linking occurs. A new public registration that uses an email controls the new account until verification; it does **not** receive the legacy account.
- Merging two existing accounts would require explicit operator approval, proof of ownership of both accounts and an audit record. It is not part of automated migration or signup.
- Legacy sessions are not imported. Owners sign in again after cutover. Machine credentials and provider tokens are re-established through the documented per-tenant flows; their plaintext is never migrated into a browser or log.
- Recovery for a legacy owner without a verified email is an operator-only, rate-limited, audited procedure after out-of-band identity verification. It may reset credentials for the known account; it must not link an unrelated account or reveal whether an email/username exists.

## 3. Current implementation findings

The audit found SQLite references in **111 source files** and **58 test files**. The schema currently contains **28 tables** and the hand-written migration module contains **12 versions**.

| Area | Current finding | Migration consequence |
|---|---|---|
| Connection | `src/db/client.ts` opens `better-sqlite3` synchronously with WAL, foreign keys and a busy timeout. `src/lib/db.ts` caches a process-wide instance. | Replace with an async PostgreSQL pool and explicit per-request transaction handles. Do not share a transaction across requests. |
| Schema | `src/db/schema.ts` uses Drizzle `sqliteTable`, text dates and integer booleans. | A PostgreSQL baseline schema must use proper constraints, foreign keys, indexes, `timestamptz`, booleans and JSON types where appropriate. Existing domain IDs should be preserved. |
| Migrations | `src/db/migrations.ts` contains 12 SQLite-specific migrations, including pragma introspection and `INSERT OR IGNORE`. | Do not replay these on Postgres. Create a clean PostgreSQL baseline, an ETL path for existing rows, and versioned Postgres migrations for later slices. |
| Queries and transactions | Synchronous prepared statements and `sqlite.transaction()` occur across auth, profile, tracks, evidence, opportunities, usage, and the agent runtime. | Convert data access to async functions. Transactions must use one checked-out client. Adapt SQLite syntax, boolean handling, case-sensitivity, timestamp ordering and conflict handling. |
| Authentication and sessions | `owner_credentials` is workspace-bound; session tokens are hashed; CSRF, same-origin checks, logout and login throttling are already implemented. There is no public registration or multi-user identity model. | Preserve the security controls. Add users, memberships, workspace-scoped sessions, registration throttling and session revocation. |
| Background jobs | `src/instrumentation.ts` starts an embedded worker. `src/jobs/store.ts` uses SQLite transactions and leases; the worker and scheduled discovery open their own SQLite connections. | Use PostgreSQL row locking (`FOR UPDATE SKIP LOCKED`) and carry `workspace_id` through job claiming, execution and completion. |
| Tests and fixtures | 58 test files construct SQLite databases directly. The existing 388 unit/integration and 53 Playwright results describe the retained product behavior, not the new SaaS architecture. | Retain the behavior coverage, move integration tests to Postgres, and add tenant-isolation workflows using real HTTP requests and cookie jars. |
| Deployment | The current service and worker run on one Fly Sprite with durable SQLite storage. The Fly URL is public and app sign-in is enforced. | The service remains on the Sprite; the database becomes external Neon. SQLite is only a migration source and rollback artifact. |
| Backup and recovery | `src/lib/sqlite-backup.ts` and `scripts/backup-database.ts` use SQLite backup APIs. | Replace production backups with Neon history/branch recovery and a tested logical export. Record retention and restore ownership. |
| Integrations | Box and Tavily are global Fly connectors. Gemini is optional and also global. The current Box folder allowlist is workspace data, but its authorization is platform-wide. | Add tenant-scoped integration state. Per-tenant Box authorization requires a different OAuth credential design. Gemini needs per-workspace consent and metering. |
| Authorization | `src/lib/authorization.ts` derives the current workspace from a session cookie and returns a SQLite handle. It does not represent membership, platform administration or a database-enforced tenant policy. | Introduce a server-only tenant context. A workspace ID supplied by a client is only a lookup key after membership verification. |

The current code is a working single-tenant product. The migration must preserve that behavior rather than assume the existing tests cover multi-tenancy.

## 4. Authoritative old tasks, titles and reuse assessment

**Authoritative source for the completion work:** [`specs/completion-tasks.md`](../completion-tasks.md) and its linked [workspace completion guide](../completion-guides/01-workspace.md). These are the task numbers and titles used in the earlier completion reviews. [`specs/tasks.md`](../tasks.md) is the older stage-3 plan; it reuses the same numbers for different work and is not the source of current task status.

| Authoritative task | Proposed treatment | Reason |
|---|---|---|
| 1.7 Build the visual system in the secure shell | **Reuse with correction** | The shell, accessibility and responsive UI remain useful. Add tenant/account states and ensure navigation never exposes a disabled or unfinished module. |
| 1.8 Create real profile review | **Reuse with correction** | Profile review, provenance and manual fallback remain. Persist under the tenant context in Postgres and keep live Gemini calls disabled until Slice 8. |
| 1.9 Connect independent track preferences | **Reuse with correction** | Separate Career, Client Acquisition and Projects settings and pausing remain. Remove single-owner assumptions and do not activate schedules before Slice 9. |
| 1.10 Finish resumable onboarding | **Reuse with correction; part superseded** | The resumable onboarding UI remains. The single-operator workspace assumption, optional Box/email setup and delivery order need to be adapted to registration and per-customer integrations. |
| 1.11 Add purposeful onboarding motion | **Reuse** | The accessible motion treatment remains useful. Re-run its focus, reduced-motion and narrow-layout checks after the onboarding flow changes. |

Related authoritative dependencies outside 1.7–1.11 are 1.2 Repair database foundation, 1.3 Resolve the real Fly connector gateway, 1.5 Enforce authenticated boundaries and 1.6 Unify workspace routes. They are inputs, not automatically accepted SaaS work.

For clarity, the numbers previously misattributed in the first draft came from the older stage-3 plan: its 1.7 connector gateways, 1.8 model extraction, 1.9 profile facts, 1.10 tracks and 1.11 onboarding correspond to the corrected work above, not to the titles in the authoritative table. Those stage-3 task numbers are not reused in this plan.

**Do not mark the earlier tasks complete for these new requirements.** Their retained tests are valuable, but their completion status applies to the old SQLite, single-owner scope. The SaaS acceptance tests in this plan are the new gate.

## 5. Target architecture

- **Runtime:** Next.js application and worker on the Sprite; PostgreSQL is the only production data store.
- **Database access:** server-only async connection pool. Domain code receives a tenant-bound database handle or transaction; synchronous SQLite handles are removed from production code.
- **Identity:** `users`, `workspaces`, `workspace_memberships`, `sessions`, login-throttle records and a platform-admin role. New registrations create a user, a workspace, a membership and onboarding state in one transaction.
- **Tenant enforcement:** every customer-owned table carries a non-null `workspace_id`. Repository functions require a tenant context derived from the session. PostgreSQL RLS is an additional boundary underneath the application checks. The application role is a non-owner without `BYPASSRLS`; tenant tables use `ENABLE` and `FORCE ROW LEVEL SECURITY`. Tenant context is set transaction-locally and cleared on commit or rollback.
- **Tenant relationships:** parent tables expose a composite unique key such as `(workspace_id, id)`; child tables use a composite foreign key with the same tenant column. This prevents a child row from referencing a parent owned by another workspace even when a policy might otherwise pass.
- **Database roles:** separate migration/owner, application, maintenance and operator roles. The app runtime never receives the migration role, Neon API key or another tenant's credentials.
- **Platform operations:** a separate admin role and `/admin` route group. No tenant-content access or impersonation by default.
- **Providers:** Box is per-workspace OAuth with encrypted tokens. Tavily, Gemini and Resend are platform-level credentials with workspace quotas and attribution.
- **Jobs:** one durable job system with workspace ownership, Postgres leases and per-job tenant context.
- **Migrations:** a fresh PostgreSQL baseline with versioned SQL, a migration lock, checksum tracking, a dry-run ETL and an updated verification record.

## 6. Data migration, post-cutover recovery and SQLite exit

### Before the production cutover

1. Slices 1–10 use Neon staging/test branches. The public production service remains on SQLite; staging runs never receive production traffic.
2. Preserve a verified SQLite snapshot and rehearse the import into a Neon staging branch. Validate row counts, key coverage, foreign keys and deterministic content digests.
3. Do not dual-write SQLite and Postgres. Do not point production at Postgres for a trial while SQLite accepts writes.

### The production cutover itself

1. The operator announces a maintenance window and disables registration and outbound jobs.
2. Freeze writes on the production SQLite service and drain in-flight work. Take the final snapshot and verify its integrity.
3. Import that snapshot into the production Neon branch and run the acceptance verifier. Any unresolved count, key or relationship discrepancy blocks cutover.
4. Switch the production app and worker to the server-only PostgreSQL connection at the same time. Re-enable traffic only after the sign-in, workspace, job and isolation smoke checks pass.
5. The **point of no return** is the first accepted production write in PostgreSQL. From that moment, the SQLite snapshot is a historical record, not a valid current restore target.

### Legacy identifier preservation and mapping

The current schema uses text IDs, most generated as UUID strings and some prefixed (for example `sig_...` and `cnt_...`). They are not cast blindly to PostgreSQL UUID columns.

- Inventory every primary key and referencing column, including externally supplied IDs. Check format, duplicates and relationship coverage before defining the mapping.
- New PostgreSQL rows use UUID primary keys. A legacy value that is already a canonical UUID and does not collide in the target table may keep that value. Otherwise the ETL assigns a new UUID and keeps the original text as `legacy_id`; two legacy IDs never share a new UUID.
- Introduce a scoped legacy-alias record keyed by entity type, workspace and original ID that points to the new UUID. Import all foreign-key references through the same mapping. A lookup must include the authenticated workspace; an alias never authorises access to another tenant.
- The mapping is deterministic and repeatable: re-running an import resolves the same source row to the same UUID and does not duplicate aliases. Duplicate/ambiguous source IDs, missing foreign-key targets or unmapped references halt the batch with a report; no guessed link is allowed.
- URLs/API callers that already use a legacy text identifier continue to resolve it as a read/write **alias inside the authorised workspace**. New generated links use the UUID. Retiring the old alias needs PM approval after the approved compatibility/rollback window; until then bookmarks are not silently broken.
- Provider IDs such as Box file IDs and email message IDs remain separate external identifiers. They are not used as our primary key or as proof of ownership. Natural values such as usernames, emails or domains never become primary keys.
- Each import report records total rows, UUIDs preserved, UUIDs assigned, aliases created and collisions/failures. Both A and B alias attempts and all cross-tenant references are part of the acceptance tests.

### Rollback after new PostgreSQL writes

| Situation | Permitted recovery | Data-loss limit |
|---|---|---|
| Failure before the first production Postgres write | Redeploy the previous app with the write-frozen SQLite snapshot | No committed production data may be lost; re-run smoke tests after restoring |
| Application bug after writes have started | Roll back to a prior application version that remains compatible with the current Postgres schema; keep Postgres authoritative | Zero committed Postgres rows or accepted jobs may be dropped by the rollback |
| Database corruption or provider incident | Use Neon point-in-time recovery or another verified backup into a new branch, validate it, then deliberately re-point the app | Loss is bounded by the approved RPO and the selected recovery point; proposed RPO is at most 5 minutes and proposed RTO is at most 60 minutes. The actual achievable values and retention must be approved before cutover |
| Business decision to return to SQLite after writes | Only a separately approved reconciliation: freeze both services, export all post-cutover accounts, workspaces, changes, usage and job state into a SQLite-compatible dataset, validate it, then switch | Zero data loss is required; if reconciliation cannot prove it, do not restore SQLite. The service stays on Postgres or remains unavailable while recovery proceeds |
| Restore of the Monday SQLite snapshot after Tuesday registrations | Not permitted | It would silently lose those registrations. The cutover gate must block this action; use a later Postgres recovery point or a reconciled export instead |

**No silent rollback to the old snapshot is allowed.** A documented rollback procedure must state which state the database is in, list the records that would be lost, name the approving operator and verify the result. The incident log records the actual recovery point. A code rollback must not run a destructive migration that makes the previous version unable to serve the preserved database.

### Recovery tests required before launch

- A staging restore drill creates a known row **after** the snapshot, restores the backup at a point after that write and confirms the row is present. A separate check confirms that an older point-time restore loses only writes after the chosen point.
- A stale-snapshot/rollback guard is tested: once a production Postgres write is recorded, the old SQLite restore path is not available as an automatic recovery.
- The previous application version is exercised against the preserved Postgres schema. Expand/contract migrations are required; destructive changes wait until the compatibility window closes.
- The drill records observed recovery time, the selected point, and the rows intentionally omitted. The PM accepts the proposed RPO/RTO after seeing these measurements. If Neon cannot meet the approved limits, cutover waits.

**Temporary SQLite usage:** migration tooling, import tests and a frozen recovery artifact only. No production request path, worker, scheduled feature or new integration may read or write SQLite after cutover. **Removal criterion:** after the approved compatibility/retention period and successful restore drill, remove the SQLite dependency, connection code, backup scripts and production database path from the runtime. Retention duration and the record-destruction policy remain pending D7.

## 7. Staging data protection, access, retention and deletion

Staging contains real customer data during import and recovery rehearsal, so it is handled as a protected environment, not as a public demo.

- **Data minimisation:** routine development and automated tests use synthetic fixtures. A production-derived copy is created only for the Slice 2 import/parity work, a specific migration rehearsal or a recovery test. Do not mask data in a way that invalidates parity without recording the limitation.
- **Named access:** the platform owner authorises access by name. Developers use their own least-privilege staging credentials; shared logins and shared secrets are not created. The application uses a separate staging role and secret from production, and never receives the Neon API key or migration owner.
- **Limit the surface:** staging is behind sign-in for its data routes, registration stays disabled except during an explicitly approved Slice 3 test, and it is excluded from search indexing. Prefer a platform network restriction or access gateway where available. Do not use live customer provider accounts or send live customer emails from staging.
- **No collateral copies:** staging data is not placed in chat, issue trackers, screenshots, test fixtures committed to source or unapproved analytics. Diagnostic output contains counts and identifiers only where needed. If an encrypted local copy is approved, it is deleted as soon as the operation ends.
- **Credential handling:** staging credentials are stored in the deployment platform's secret store, rotated when access changes and revoked immediately if exposed. Provider calls use test doubles or dedicated test accounts; production credentials are not reused.
- **Deletion authority:** only a named operator can delete a staging branch. Before deletion, stop the staging app and worker and revoke its credentials; after deletion, verify that the branch is no longer reachable. Record the branch, actor, time, reason and any backup retention that remains. Never run a staging deletion command against the production project or branch.

| Staging data | Proposed retention | Disposal |
|---|---|---|
| Production-derived staging database copy | No more than 14 days after the checkpoint or drill that used it, unless a named operator records a short extension | Delete the branch and revoke access; record residual Neon history retention |
| Raw production copy used for rehearsal | Only for the rehearsal window, then delete; do not keep a second working copy | Verify deletion from the approved storage location |
| Synthetic test workspaces | No more than 7 days after the relevant slice review unless still needed for the next accepted slice | Delete with the test branch |
| Import/ETL reports | Metadata only, retained for the approved audit period (proposed 90 days) | Delete under the audit-retention rule; no imported content included |
| Access/audit logs | No tenant content; proposed 30 days | Delete or expire under the approved logging policy |

These durations are proposed for D12 approval. A provider's point-in-time recovery history may remain after a branch is deleted; record that residual period and prevent further copies rather than claiming immediate erasure. A deletion is complete only when the active copy is gone, credentials are revoked and residual provider retention is documented. An incident involving staging data triggers access revocation, investigation and an operator-approved recovery/deletion record without touching production.

## 8. Verification standard for every slice

Each slice is checked with its focused tests, the prior slice regressions, all Playwright journeys that exercise touched routes, `typecheck`, and the production build. Mocked provider tests must be labelled as mocked. Live provider checks are separate and are reported as live or unverified. Tenant-isolation tests must use two real sessions and actual application routes; direct unit checks of helper functions are not sufficient.

## 9. Detailed slices

All work in Slices 1–10 is against Neon staging/test branches. The current production service stays on SQLite and production public signup is disabled. A staging capability is not a production launch. Unfinished or unsafe features stay behind disabled flags and are not linked from the reachable UI. No live Gemini call is permitted before Slice 8; no customer Box data access before Slice 7; no scheduled automation before Slice 9; no production Postgres writes before Slice 11.

---

### Slice 1 — PostgreSQL foundation and an authenticated workspace journey

#### 1. Objective

Replace one narrow slice of the synchronous SQLite path with a real PostgreSQL path: identity, sessions and workspace settings. An operator-provisioned staging user must be able to sign in, see only their own workspace, change its display name and sign out.

#### 2. User journey

A staging operator creates a verified owner account through a server-only bootstrap command. The owner signs in at the Postgres-backed staging app, lands in their workspace, renames it, sees the change after reload and signs out. Another session for the same account is independent. The public Hack-mas service is unchanged.

#### 3. Existing implementation findings

Authentication is currently tied to `owner_credentials` and synchronous SQLite; there is no user/membership model and no registration. Session tokens are hashed and CSRF/logout/throttle protections exist. Those security behaviours are retained, but authorisation must become asynchronous and membership-based.

#### 4. Files and modules affected

- `src/db` PostgreSQL client, transaction helper and migration runner; configuration validation.
- `src/lib/session.ts`, `src/lib/authorization.ts`, `src/modules/auth`, `src/app/(auth)`.
- The secure workspace shell and workspace-settings page; navigation limited to delivered modules.
- Test setup for a disposable Postgres test database; no conversion of profile, evidence, Box or job code in this slice.

#### 5. Database changes

- Add a versioned PostgreSQL migration ledger with checksums and one migration lock. Create only the identity/workspace baseline: `users`, `workspaces`, `workspace_memberships`, `sessions` and auth-throttle records.
- Use real UUID keys, `timestamptz`, booleans, normalised unique login identifiers and non-null tenant columns. New users have nullable email/username fields suitable for documented legacy-account transition; email is not inferred from a username.
- Enforce one owner membership for the staging journey and one active session record per token hash. Expired and revoked sessions are rejected.
- Add the transaction helper that binds a tenant ID to a checked-out connection. RLS completion and composite tenant foreign keys are delivered and tested in Slice 4; the schema is designed for them now.

#### 6. Dependencies

- Explicit D1, D2 and D10 decisions; an operator-authorized Neon project/role and staging connection secret.
- Staging-only bootstrap; no public registration, no email delivery and no production data.

#### 7. Implementation checklist

- [ ] Remove synchronous DB access from the included auth, session and workspace-settings paths only.
- [ ] Create and test migrations, the lock and the transaction helper; make bootstrap refuse default/printed credentials.
- [ ] Implement password sign-in, secure cookie, CSRF/origin checks, throttling, session revocation and logout.
- [ ] Build the workspace landing/settings journey and redirect unauthenticated or unauthorised requests safely.
- [ ] Add an explicit staging-only operator bootstrap and an audited smoke test account.
- [ ] Add structured, secret-free logging for auth outcomes and migration failures.

#### 8. Acceptance criteria

- **AC-1.1:** On a fresh Neon branch, migrations apply once; a second run is a no-op; a deliberately altered checksum fails.
- **AC-1.2:** The staging owner signs in through the real UI, sees only their workspace, renames it and sees the persisted value after reload and a new session.
- **AC-1.3:** Logout revokes the session; anonymous, expired, revoked and changed-owner-session requests receive no workspace data.
- **AC-1.4:** Sign-in, cookie, CSRF, origin and throttle tests pass; secrets, hashes and tokens are absent from logs and HTML.
- **AC-1.5:** Test evidence shows PostgreSQL handled the journey and no public production service was pointed at Postgres.

#### 9. Automated test requirements

- Fresh migration, re-run and checksum-failure integration tests against real Postgres.
- Real HTTP/session tests for login, logout, CSRF, throttling and revoked sessions; a browser test for rename and reload.
- Concurrent sessions and an interrupted-request test verify no shared transaction handle leaks between requests.
- This slice has no live provider tests.

#### 10. Verification commands

- `npm test -- tests/integration/postgres-migrations.test.ts tests/integration/postgres-auth.test.ts`
- `npm run typecheck`
- `npm run build`
- The slice-specific browser test for the workspace-settings journey (exact path added with the implementation); run against the staging database.

#### 11. Security considerations

- Use a least-privilege server-only DB role and never expose the connection URL. Migrations use a separate role.
- Keep session token hashes, CSRF, same-origin validation and expiry. Limit login and verification throttles.
- The staging owner is created by an operator command; no default credentials, seed-at-startup or client-side role selection.

#### 12. Definition of done

- The narrow auth/workspace journey runs on Postgres staging, with evidence from fresh migrations and real sessions.
- Production remains on the current SQLite app; no other domain claims parity yet.
- Commit, exact tests, typecheck/build and limitations are reported for PM review.

#### 13. Risks and unresolved decisions

- D1, the D5 transition, D2, D10 and D12 were approved on 2026-12-30. The operator authorized the dedicated Neon staging branch; the authorized 2A Neon verification passed and was recorded. Final 2A acceptance is recorded in [the 2A acceptance evidence](slice-2a-acceptance.md), which authorized batch 2B. Batch 2B was accepted by the PM, closing Slice 2; see [the 2B review record](slice-2b-acceptance.md). Slice 3 is awaiting PM review; see [the Slice 3 acceptance evidence](slice-3-acceptance.md).
- The schema may need adjustment when legacy users are imported in Slice 2. The migration must remain additive.
- The staging bootstrap is not an account-recovery mechanism.

#### Migration and rollback

Staging-only: stop the staging app, drop or recycle only the staging test branch and restore a prior schema branch if needed. This slice never modifies production SQLite. There is no production data-loss risk because production does not use this path.

---

### Slice 2 — Migrate the remaining existing data domains with verified import and parity

#### 1. Objective

Bring the existing product's remaining data and request paths onto Postgres in two sequential, independently reviewable batches. Preserve working single-tenant behaviour and every imported record. Batch 2A must be accepted before batch 2B starts; this remains staging-only and is not public multi-tenant operation.

#### 2. User journey

After the batch 2A import, the legacy owner signs in on staging and reviews an imported profile and track preferences. After the separately accepted batch 2B import, the owner can also inspect imported evidence, opportunities and queued work. External model, Box and email operations stay disabled or use explicitly labelled test doubles until their later slices.

#### 3. Existing implementation findings

The schema has 28 SQLite tables, and synchronous DB calls occur across profile, proof, opportunities, usage and jobs. The existing migrations use SQLite-specific pragmas and cannot be replayed. The old completion guides cover the UI and domain behaviour, but not PostgreSQL or tenant isolation.

#### 4. Files and modules affected

- The remaining `src/modules` data domains and their repositories; document/evidence storage metadata; generated-output and usage records.
- The embedded worker and job store paths needed to preserve existing queued work.
- The full PostgreSQL baseline and ETL/validator, plus converted integration tests.
- Authoritative old tasks 1.8 and 1.9 provide the profile/track UI and behaviour being preserved; their live model and schedule dependencies remain disabled.

#### 5. Database changes

- Import the remaining domains in two separately approved batches. **Batch 2A:** legacy owner/workspace mapping, profile facts and provenance, resumable onboarding and track preferences, plus the small data set needed to render those screens. **Batch 2B:** evidence and lineage, opportunities, documents, discovery, usage and job/outbox state. The inventory confirms the exact table list for each batch; no table may move between batches without a plan revision.
- Apply real constraints, foreign keys and indexes for each batch. Every customer-owned table has a non-null `workspace_id`. Preserve row contents and relationships using the legacy-identifier rules in Section 6: valid unused UUIDs may be retained; other text IDs receive new UUIDs plus scoped legacy aliases. Do not cast arbitrary text to UUID.
- Map the legacy owner through the Slice 1 identity model; copy existing usernames and password hashes without inventing emails. Create memberships only for the owner's own workspace. Duplicate or conflicting identities fail the import for manual resolution.
- Do not import old sessions. Use composite uniqueness/foreign keys for new tenant relationships; RLS enforcement and the release-gate attacks are completed in Slice 4.

#### Slice 2 review checkpoints

| Checkpoint | Scope and entry condition | Required acceptance evidence | What happens next |
|---|---|---|---|
| **2A — Workspace and preference data** | Legacy owner/workspace mapping, profile/provenance, resumable onboarding and track preference tables plus their real UI/API paths. Entry: accepted Slice 1 and approved staging copy access. | Fresh and existing migrations; counts/keys/relationships/digests for the 2A table inventory; ID mapping report; duplicate-identity handling; legacy owner profile/track browser journey; provider-disabled proof; typecheck/build and exact test output. | Stop for explicit PM acceptance. Do not start 2B or call 2A “Slice 2 complete” in the meantime. |
| **2B — Evidence, opportunities and job state** | Remaining imported domains and their repositories, including job/outbox state, but with scheduling and live delivery disabled. Entry: recorded PM acceptance of 2A. | Equivalent parity evidence for the 2B table inventory; imported evidence/opportunity inspection; job-claim import/concurrency tests; no live provider calls; full Slice 2 regression; typecheck/build. | Stop for PM acceptance of Slice 2 before Slice 3. |

Each checkpoint has its own report and commit(s), and no 2B work is hidden in a 2A acceptance claim. If 2A is rejected, fix or revise it before 2B begins. The checkpoint boundary does not weaken the final acceptance criteria below.

#### 6. Dependencies

- Accepted Slice 1, a verified copy of the current SQLite database and a disposable staging branch. Batch 2B additionally requires recorded acceptance of 2A.
- Decisions D1/D5, the legacy identity policy and the D12 staging-data rules; no production cutover or public signup.

#### 7. Implementation checklist

- [x] Inventory tables, keys, relationships and nullable fields; assign each table to 2A or 2B and produce the identifier mapping and exclusion list.
- [x] Build a repeatable ETL and validator for counts, key coverage, relationships and deterministic content digests.
- [x] Convert the 2A repositories and transactions to async Postgres, preserving mapped IDs and behaviour.
- [x] Rehearse the 2A import, run its tests/build and report exact evidence; PM acceptance was recorded on 2026-12-30. See [the 2A acceptance evidence](slice-2a-acceptance.md).
- [x] After 2A acceptance, convert and import the 2B domains; keep scheduled external actions disabled.
- [x] Convert the relevant old behaviour tests and add imported-data parity journeys for each batch.
- [x] Disable live Gemini, Box and email entry points in staging until Slices 7–9; manual product paths must still work.
- [x] Rehearse the 2B import into a fresh branch and report discrepancies; **stop for Slice 2 acceptance**. The local fresh-database 2B rehearsal passed; an additional Neon branch rehearsal was not authorized for this batch. PM accepted Batch 2B and closed Slice 2, authorizing Slice 3. See [the 2B acceptance evidence](slice-2b-acceptance.md).

#### 8. Acceptance criteria

- **AC-2.1 (2A):** The batch 2A table inventory imports with zero unexplained row, key or relationship differences; a second import can be rerun safely.
- **AC-2.2 (2A):** The legacy owner can sign in with the retained username/password and see their imported profile, onboarding and track preferences through the real UI.
- **AC-2.3 (2A):** Duplicate or conflicting identities halt with a report and are not merged or silently discarded.
- **AC-2.4 (2A):** No live provider call is made by the migrated paths in tests or staging demonstrations; manual paths work.
- **AC-2.5 (both batches):** Legacy IDs map deterministically under Section 6; repeat import preserves the same UUIDs; old aliases resolve only inside the authorised workspace; duplicate, ambiguous or unmapped references fail.
- **AC-2.6 (2B):** The remaining verified tables import with zero unexplained differences; the owner can inspect evidence/opportunities and queued work without triggering schedules.
- **AC-2.7 (2B):** Concurrent imports/jobs preserve foreign keys and do not lose or duplicate rows.
- **AC-2.8 (both batches):** Production remains on SQLite; no production secret or production traffic is used; scheduling and live providers stay disabled.
- **AC-2.9:** A recorded PM acceptance exists for 2A before 2B begins, and for 2B before Slice 3 begins.

#### 9. Automated test requirements

- Real Postgres migration and ETL tests for each batch's table inventory, from both an empty database and the current SQLite fixture; compare counts, keys, relationships and content digests.
- **2A acceptance:** HTTP/browser parity tests for the owner's imported profile, onboarding and tracks, plus identifier-alias resolution and duplicate-identity failure cases.
- **2B acceptance:** evidence/opportunity/job-import tests and the owner's imported inspection journey. Verify a run with scheduling disabled and no live provider calls.
- Concurrency and failure-injection tests for interrupted ETL and job claiming; one transaction per operation. ID mapping tests cover valid UUID preservation, prefixed text IDs, collisions and cross-tenant alias denial.
- Provider fixtures verify that disabled paths fail closed. Live Box/Gemini/email verification is explicitly out of scope.

#### 10. Verification commands

- **2A:** `npm test -- tests/integration/postgres-import-2a.test.ts tests/integration/postgres-id-map-2a.test.ts`
- **2A:** The migrated profile, onboarding and tracks browser suite; label imported-data fixtures in the evidence.
- **2B:** `npm test -- tests/integration/postgres-import-2b.test.ts tests/integration/postgres-jobs-import.test.ts`
- **2B:** The imported evidence/opportunity inspection browser suite.
- Run `npm run typecheck`, `npm run build` and the proposed Postgres migration/verify command against a fresh staging branch for **each checkpoint**, printing no secrets.
- Report each checkpoint separately and obtain its acceptance before the next.

#### 11. Security considerations

- Never modify the source SQLite artifact. Store its copy encrypted and access-controlled.
- Do not migrate old provider tokens into tenant-authorised integrations without the later per-customer flow; revoke or disable shared credentials in the new app.
- Keep imported customer content under the same workspace membership; avoid logging payloads or digests that reveal customer content.

#### 12. Definition of done

- The existing product's data and core journeys work on staging PostgreSQL with repeatable, reconciled imports and correct legacy-ID mapping.
- **2A** has recorded PM acceptance before **2B** starts; **2B** has recorded PM acceptance before Slice 3 starts.
- Live providers and automation remain disabled, and production is unchanged.
- Each checkpoint's exact import report, tests, build and limitations are reported.

#### 13. Risks and unresolved decisions

- The two batches remain substantial and the large-inventory risk persists; a new domain or inherited row class is not added silently to either checkpoint. If the inventory or scope proves wrong, stop and return to the PM with a revised boundary.
- Schema gaps, legacy duplicates and ambiguous identifier mappings may be discovered during ETL; they block the affected batch rather than being guessed.
- Legacy provider tokens may be non-recoverable; reauthorisation is expected.

#### Migration and rollback

Run each batch only against staging. A 2A failure stops the new app and discards/re-imports that staging branch from the unchanged source snapshot. After 2A acceptance, a 2B failure must not delete the accepted 2A data: restore the staging state and re-import 2B. Production SQLite is untouched. No staging signup data needs preservation yet. Delete the production-derived staging copy under the Section 7 retention rule after the relevant checkpoint.

---

### Slice 3 — Self-service registration, email ownership verification and private workspaces

#### 1. Objective

Let a new customer create an account and receive an isolated private workspace, with email ownership, safe recovery and a one-step activation journey. This is implemented and tested in staging only; it does not open production signup.

#### 2. User journey

A visitor creates an account with email and password. A private workspace exists but is inaccessible while the email is unverified. The user follows a single-use verification link, reaches onboarding, signs out, signs in again and can request a password reset. A second customer can do this at the same time without seeing the first customer's workspace.

#### 3. Existing implementation findings

The old app has one operator-provisioned owner and no registration, email verification or public account recovery. The existing login, CSRF and throttling controls are reusable. Resend is not connected, so live email is an external dependency.

#### 4. Files and modules affected

- Registration and sign-in routes, verification/recovery pages and account-status handling in `src/modules/auth` and `src/app/(auth)`.
- Email-verification/reset token storage and delivery adapter; a test delivery sink for automated runs.
- Workspace provisioning transaction and the secured shell; no Box, Gemini or job setup by default.

#### 5. Database changes

- Add email-normalised identity and unique constraints, membership creation, account verification status, hashed single-use verification/reset tokens with expiry/use records, and throttles.
- Create user, private workspace and owner membership in one transaction. Failure leaves no partial account. Duplicate/concurrent registration is resolved by database uniqueness, not a read-then-write check.
- Do not auto-link to a legacy record on matching email or username. If an address is already attached, fail safely and show a generic recovery/support route.
- If production later enables signup, a token is sent only after commit. Tokens are invalidated on resend and must not appear in logs.

#### 6. Dependencies

- Accepted Slice 2; explicit D1 and D5 approval; verified Resend or an approved equivalent for a real manual staging demo. Tests can use a clearly labelled test delivery sink.
- No production registration enablement, and no external provider connection on signup.

#### 7. Implementation checklist

Evidence: [Slice 3 implementation evidence](slice-3-acceptance.md).

- [x] Build accessible signup, verification, resend, sign-in, logout and recovery pages with generic failure messages.
- [x] Implement atomic account/workspace provisioning and concurrency-safe uniqueness.
- [x] Implement verification/reset token lifecycle, throttling and session revocation after reset.
- [x] Restrict unverified users to the verification screen; keep workspace content and jobs inaccessible.
- [x] Preserve legacy username sign-in; no email-claiming path is exposed from an unauthenticated surface.
- [x] Add a production-disabled signup flag and visible disabled state when the environment does not allow signup.
- [x] Test the journey with real cookies, browser pages and a real Postgres database.

#### 8. Acceptance criteria

- **AC-3.1:** Customers A and B register independently, receive separate private workspaces and remain simultaneously signed in.
- **AC-3.2:** Each unverified account can only reach verification/resend/logout/recovery; direct workspace URLs reveal no content.
- **AC-3.3:** A valid verification unlocks the account; invalid, reused, expired or superseded links fail safely.
- **AC-3.4:** Concurrent registration with the same email produces one account; no orphan workspace or duplicate membership appears.
- **AC-3.5:** Password recovery is possible only through a verified address and revokes existing sessions after reset.
- **AC-3.6:** Existing legacy usernames still work; no new registration is linked to a legacy account by email/username match.
- **AC-3.7:** Production signup remains disabled after this slice's acceptance.

#### 9. Automated test requirements

- Real-HTTP A/B signup, simultaneous sessions, verification and logout tests with a real Postgres branch.
- Browser tests for the unverified screen, direct-URL denial, resend throttling, expired links and recovery.
- Concurrency tests for duplicate signup, token redemption and recovery.
- A mock email-delivery test proves the link is generated and delivered by the adapter; any live Resend check is separately labelled.

#### 10. Verification commands

- `npm test -- tests/integration/postgres-registration.test.ts tests/integration/postgres-recovery.test.ts`
- `npm run typecheck`
- `npm run build`
- The signup/verification browser journeys.
- Run staging with the signup flag explicitly enabled; run production configuration check that the flag is off.

#### 11. Security considerations

- Hash verification/reset tokens; use short expiry and single-use invalidation; rate-limit by account and source without leaking whether an account exists.
- Keep passwords out of logs and URLs; do not use long-lived query tokens. No automatic account linking, invitations or mail delivery before email verification.
- Do not trust a client-supplied workspace ID at signup; create it server-side in the account transaction.

#### 12. Definition of done

- Public registration works in staging, A/B accounts are isolated by membership/application checks, and both email and recovery paths have evidence.
- Production signup is disabled. Registration is not claimed as a public launch.
- Tests, typecheck/build and limitations are reported.

#### 13. Risks and unresolved decisions

- D5 email wording, unverified-workspace retention and Resend/domain setup need PM authorization.
- Email deliverability cannot be proven by a mock. A live test is required before production signup is enabled.
- Slice 4's database-level isolation and later integrations are still required; this slice does not waive those gates.

#### Migration and rollback

This is staging-only. Disable the signup flag and stop the staging app; no production data exists in this path. For a staging rollback, preserve published accounts if useful, otherwise recycle the branch. Never apply the same cleanup to production.

---

### Slice 4 — Complete tenant isolation and security release gate

#### 1. Objective

Make cross-tenant access fail at both the application and the database boundary for every domain delivered so far, and prove the result with adversarial tests. Passing this gate does not open public registration.

#### 2. User journey

Customers A and B are signed in at the same time. Neither can reach the other's workspace by changing a URL, object ID, workspace ID or request payload. The same checks fail when the database is used directly through the application role with no tenant context. Each still has a working own-workspace journey.

#### 3. Existing implementation findings

The current `resolveWorkspace` derives a workspace from the cookie and returns a SQLite handle. There is no membership or row-level policy. The new repositories are scoped by application parameters, but a missed predicate would still be a full-data breach.

#### 4. Files and modules affected

- PostgreSQL role/grant and RLS policies, migration ownership; database helper and tenant-context code.
- Every repository and API route in the delivered identity, workspace, content, evidence and opportunity domains.
- Test fixtures for two simultaneous real sessions, direct database connections and pooled connections.

#### 5. Database changes

- Create a non-owner application role that is not a superuser, cannot `SET ROLE` to the migration owner and has no `BYPASSRLS`. Use separate migrator/owner and maintenance roles. Confirm the role attributes in a test.
- Enable and **force** RLS on every customer-owned table. Policies use the transaction-local workspace/user context set server-side; missing or invalid context must deny, not fall back to a listing. Do not ship permissive `USING (true)` policies for tenant tables.
- Add composite unique keys `(workspace_id, id)` and composite foreign keys so child records cannot reference a parent in another workspace. Test that any cross-tenant reference is rejected rather than merely hidden.
- Set context only after resolving the authenticated session and verified membership. Use `set_config(..., true)` inside the same transaction; never a session-wide setting. The transaction helper owns cleanup on commit, rollback and returned connections.

#### 6. Dependencies

- Accepted Slices 1–3 and explicit D6 approval; Postgres role provisioning from D2.
- The delivered modules' table inventory and a complete route/object-ID map for attack tests.

#### 7. Implementation checklist

- [x] Implement role separation without changing the migration owner into the runtime role.
- [x] Apply RLS to every delivered tenant table, including membership/session/identity relationships where tenant-scoped.
- [x] Remove every unchecked `workspace_id` argument as sufficient authorization; verify session → membership → tenant context on the server.
- [x] Add composite tenant constraints and a migration test that tries to attach an A child to a B parent.
- [x] Add an interleaved two-session/pool test and a failure-path cleanup test.
- [x] Ensure feature flags keep later Box, Gemini and automation modules unavailable; signup remains disabled in production.

#### 8. Acceptance criteria

- **AC-4.1:** For every delivered domain, A cannot read, edit, delete or act on B's object by URL, ID, query parameter or request payload; B's data is unchanged.
- **AC-4.2:** The application role is non-owner, cannot use role switching and has no `BYPASSRLS`; direct queries with no context return no tenant rows or fail.
- **AC-4.3:** Inserting/updating a child with B's parent ID under A's context fails at the database constraint or policy.
- **AC-4.4:** A committed or rolled-back transaction leaves no tenant context on the pooled connection; interleaved work for A and B cannot cross-read.
- **AC-4.5:** Changing only the client-supplied workspace ID never grants membership or changes the effective tenant context.
- **AC-4.6:** The security suite covers all tables/routes delivered to date and reports uncovered exceptions explicitly.
- **AC-4.7:** Production signup remains disabled after this gate; Box, Gemini and automation remain unavailable.

#### 9. Automated test requirements

- Two real HTTP cookie jars plus database seeding, with mutations as well as reads; assert both the denied response and unchanged row state.
- Direct SQL as the app role to verify role attributes, missing-context denial and cross-tenant insert attempts.
- A pooled-connection test with overlapping transactions and explicit cleanup after success and failure.
- A route/table coverage check that lists any unscoped or policy-exempt table for review.

#### 10. Verification commands

- `npm test -- tests/integration/postgres-isolation.test.ts tests/integration/postgres-rls-roles.test.ts`
- `npm test -- tests/integration/postgres-pool-context.test.ts`
- `npm run typecheck`
- `npm run build`
- Run the two-session tenant-isolation browser journey against staging.

#### 11. Security considerations

- Application scoping and RLS are complements, not alternatives. Role attributes and policy privileges must be checked directly rather than inferred from a passed route test.
- Do not expose database error details that identify another tenant's object. Log denial events with opaque identifiers, not payloads.
- A platform-admin role, if added later, must not be reachable through a customer session and is separately approved.

#### 12. Definition of done

- The security gate has evidence for all delivered domains, including direct IDs/payloads, role attributes, cross-tenant foreign keys and pool context cleanup.
- No unsafe integration is exposed because no public registration is enabled in production.
- The next slice can add profile behaviour without reopening the isolation model.

#### 13. Risks and unresolved decisions

- A table or route omitted from the coverage inventory is a security defect; the inventory must be generated and reviewed, not recalled.
- The migration role's broader privileges must not leak into runtime configuration.
- Signup production activation, live providers and jobs remain separate approvals.

#### Migration and rollback

RLS/role migration is tested on staging with the data branch preserved. If rollback is needed before production cutover, restore the prior staging branch and app; never disable RLS in production to work around a bug. No production cross-tenant capability is enabled by this slice.

---

### Slice 5 — Independent profile and onboarding

#### 1. Objective

Let each verified customer build and review their own profile and resume onboarding independently, with manual entry as the fully functional path. Gemini extraction stays disabled until Slice 8.

#### 2. User journey

A verified owner reaches onboarding, enters or edits profile facts, rejects or confirms them, leaves mid-flow and resumes later from the saved state. B can do the same without seeing or changing A's profile. No model request is made.

#### 3. Existing implementation findings

The authoritative completion tasks 1.8 (Create real profile review), 1.10 (Finish resumable onboarding) and 1.11 (Add purposeful onboarding motion) provide the useful UI and behaviour. The old extraction route uses a global Gemini connector, and onboarding assumes a single operator/provisioned owner.

#### 4. Files and modules affected

- `src/modules/profile`, onboarding API/routes and UI under the authenticated workspace shell.
- Profile-fact provenance/confirmation persistence and onboarding progress fields.
- Navigation and accessibility updates from completion task 1.7 where required.

#### 5. Database changes

- Add tenant-owned profile records, evidence/provenance links, confirmation/rejection state and resumable onboarding progress with non-null workspace IDs and proper foreign keys.
- Store validation and uniqueness constraints for confirmed facts; do not overwrite history when a fact is rejected. Use the established RLS and tenant-context path.
- Leave AI-extraction tables/usage extensions for Slice 8; this slice writes manual facts only.

#### 6. Dependencies

- Accepted Slice 4, including RLS and signed-in isolation.
- Authoritative tasks 1.8, 1.10 and 1.11 as reusable inputs; live Gemini consent/budget remains a Slice 8 dependency.

#### 7. Implementation checklist

- [x] Build onboarding and profile-review screens with accessible validation, clear saved states and resume.
- [x] Wire confirmation, rejection and manual editing to tenant-scoped Postgres repositories.
- [x] Ensure a reload after partial completion restores only the signed-in customer's state.
- [x] Hide or disable model-extraction actions until Slice 8; no background extraction is scheduled.
- [x] Re-run focus, reduced-motion and mobile-layout browser tests after changes.

#### 8. Acceptance criteria

- **AC-5.1:** A and B can each enter, confirm, reject and edit facts without any cross-tenant read or write.
- **AC-5.2:** Onboarding resumes after sign-out/sign-in at the correct saved step and facts; another customer cannot resume A's session state.
- **AC-5.3:** Manual entry works with Gemini unavailable and no provider call is attempted.
- **AC-5.4:** Rejected facts are excluded from downstream profile output while provenance remains auditable within the tenant.
- **AC-5.5:** Accessibility, keyboard, reduced-motion and mobile checks pass for the updated flow.

#### 9. Automated test requirements

- Real HTTP/browser onboarding journeys for A and B, including resume and cross-tenant direct-ID denial.
- Integration tests for manual facts, rejection/confirmation and saved progress using Postgres.
- A network/provider spy confirms zero live model calls while the feature flag is off.
- Existing domain tests are retained as regression evidence where their scope still applies.

#### 10. Verification commands

- `npm test -- tests/integration/postgres-profile.test.ts tests/integration/postgres-onboarding.test.ts`
- `npm run typecheck`
- `npm run build`
- The onboarding browser flow, including interruption/resume and reduced-motion checks.

#### 11. Security considerations

- Authorise resumption from the session and workspace membership; never trust a client-supplied onboarding/user ID.
- Do not log profile content, API keys or a model prompt. Disabling extraction must fail closed, not fall back to a shared global connector.
- Provenance records are tenant-visible only to the appropriate member.

#### 12. Definition of done

- Profile and onboarding work independently on Postgres, with manual entry and no model spend.
- The reusable old UI/test behaviours are retained without relying on single-owner assumptions.

#### 13. Risks and unresolved decisions

- The live Gemini UX promised by the old completion task is intentionally deferred; labels must communicate that accurately.
- The final scope of required profile fields and consent wording depends on PM product approval.

#### Migration and rollback

Staging-only. Disable the onboarding route/feature flag, preserve or restore the staging branch, and redeploy the previous compatible app if necessary. No production data is involved. A future schema rollback must not discard confirmed customer facts.

---

### Slice 6 — Independent track settings

#### 1. Objective

Let each customer independently configure Career, Client Acquisition and Projects tracks, with confirmation and pause controls, but without enabling schedules until the automation slice.

#### 2. User journey

A signs in, enables two tracks, changes their preferences and pauses one; B configures a different set. A and B each see only their own settings after reload. Discovery jobs are not started by these changes.

#### 3. Existing implementation findings

The authoritative completion task 1.9 (Connect independent track preferences) provides the settings model and pause behavior. Current code persists one type at a time and assumes a single owner. Its schedule effects are not acceptable before tenant-aware automation exists.

#### 4. Files and modules affected

- `src/modules/tracks`, settings API/UI and validation.
- Track persistence, confirmation state and onboarding links; no scheduler entry point changed yet.

#### 5. Database changes

- Add tenant-owned track settings with a unique workspace/type constraint, validated weights/preferences and pause state.
- Preserve history of setting changes where required by the existing model. Existing schedule/job tables remain dormant until Slice 9.

#### 6. Dependencies

- Accepted Slice 5 and its tenant-scoped onboarding/profile state.
- Authoritative task 1.9 and current domain semantics; decision on track defaults/validation remains part of product review.

#### 7. Implementation checklist

- [x] Convert track persistence and validation to the async tenant-context path.
- [x] Build the independent settings UI with save/validation/pause states.
- [x] Ensure track changes update onboarding progress but do not enqueue discovery.
- [x] Add per-tenant admin/read checks and direct-ID denial tests.

#### 8. Acceptance criteria

- **AC-6.1:** A and B independently save distinct Career, Client Acquisition and Projects settings.
- **AC-6.2:** A paused track stays paused after reload and retains its settings.
- **AC-6.3:** Invalid weights/preferences are rejected with an accessible inline error; valid settings persist.
- **AC-6.4:** Changing a track enqueues no job and makes no external call.
- **AC-6.5:** Cross-tenant settings reads/writes by URL or payload fail and leave B unchanged.

#### 9. Automated test requirements

- Real Postgres repository and HTTP tests for multiple tracks, validation, pause and independent customers.
- Browser test for settings persistence after sign-out/sign-in.
- A job-store spy asserts no scheduling occurred.

#### 10. Verification commands

- `npm test -- tests/integration/postgres-tracks.test.ts`
- `npm run typecheck`
- `npm run build`
- The track-settings browser journey.

#### 11. Security considerations

- Use the session-derived tenant; never accept a workspace ID as an alternative owner key.
- Do not expose track settings across workspaces in generated onboarding links or error states.
- No live provider credentials are needed for this slice.

#### 12. Definition of done

- A and B maintain independent configurations, with validation, pause and accessible UI evidenced.
- Scheduling remains disabled until the automation gates pass.

#### 13. Risks and unresolved decisions

- Existing schedule assumptions may need a data migration in Slice 9; do not implement one here.
- Product defaults and weights need an explicit decision rather than being inferred from legacy data.

#### Migration and rollback

Staging-only. Disable the track-settings flag and restore the prior staging branch if required. A code rollback must keep already-saved settings readable. Production remains unaffected.

---

### Slice 7 — Customer-specific Box authorization and evidence isolation

#### 1. Objective

Give each customer their own Box connection and ensure only that customer's authorized files can become evidence. A shared platform Box connection must not be used for customer files.

#### 2. User journey

A verified owner connects their own Box account, chooses an allowed folder and sees authorised evidence. B connects a different Box account or stays disconnected. B cannot use A's connection ID, file ID, callback parameters or background job to access A's files. Either customer can disconnect and lose future access.

#### 3. Existing implementation findings

Box is currently a global Fly connector and its folder allowlist is workspace data while authorization is platform-wide. There is no per-customer OAuth state, encrypted token store or per-workspace revocation path.

#### 4. Files and modules affected

- Box authorization, callback, token and client modules; per-tenant integration records.
- Evidence import/indexing routes and UI for connection status and folder selection.
- Server secret configuration and encryption-key rotation tooling; provider test doubles.

#### 5. Database changes

- Add workspace-owned Box connection records containing encrypted access/refresh tokens, granted scopes, expiry, status, owner/admin metadata and a per-connection folder allowlist.
- Add OAuth state/nonce records with short expiry, single use and a binding to the initiating user, workspace, callback and PKCE verifier.
- Require every evidence/file record to reference the same workspace and connection. Use composite tenant constraints and RLS.
- Store only minimum folder/file metadata needed for the product; provider tokens never appear in responses.

#### 6. Dependencies

- Accepted Slice 4 isolation; approved D3 and an operator-created Box developer app with approved scopes and redirect URL.
- A server-only encryption key with a documented rotation plan. Live Box verification needs real Authorization; mocked tests alone do not establish it.

#### 7. Implementation checklist

- [x] Implement OAuth state/nonce/PKCE, callback validation and least-privilege scopes.
- [x] Encrypt tokens at rest, support key rotation and never log or return them.
- [x] Enforce the folder allowlist on every read and write, including background jobs.
- [x] Add connection status, reauthorization and disconnect/revoke UI and server handling.
- [x] Disable Box entry points until configured; keep unrelated manual evidence journeys working.
- [x] Add a provider double for deterministic failure tests and separately record any live check.

#### 8. Acceptance criteria

- **AC-7.1:** A can connect only their own Box account; the OAuth callback rejects altered, expired, reused or mismatched state.
- **AC-7.2:** A's files and evidence cannot be read, indexed or mutated by B through connection, file or workspace IDs or payload fields.
- **AC-7.3:** Only approved folders are accessible; attempts to use files outside the allowlist fail.
- **AC-7.4:** Tokens remain server-side and encrypted; they do not appear in HTML, URLs, API responses or logs.
- **AC-7.5:** Disconnecting revokes/expires the local connection and stops future sync; already-imported evidence remains governed by tenant retention.
- **AC-7.6:** A job cannot run Box operations for a different workspace or with a platform-global token.
- **AC-7.7:** Live verification status is reported separately; without authorized credentials it is “unverified,” not passed.

#### 9. Automated test requirements

- OAuth callback tests with state alteration, reuse, expiry and wrong user/workspace.
- Real HTTP A/B tests for connection, folder selection and evidence access; database tests for token encryption and tenant constraints.
- A provider double tests revocation, expired tokens, scope denial and transcription/index failure without real credentials.
- A bounded live check is run only with separate approval and omit tokens from evidence.

#### 10. Verification commands

- `npm test -- tests/integration/box-oauth.test.ts tests/integration/box-isolation.test.ts`
- `npm run typecheck`
- `npm run build`
- The Box connection/evidence browser journey using a test double, plus a manually approved live check if available.

#### 11. Security considerations

- Use encrypted token storage, secret/key rotation and a strict redirect allowlist. Prefer the least Box scopes; never use the Fly Box connector for customer data.
- Validate the tenant from the current session and connection, not from the Box file metadata or callback query alone.
- Revoke tokens that leak; keep provider error details away from other tenants. Do not import customer data into shared folders.

#### 12. Definition of done

- Customer-specific Box authorization, encrypted token handling, folder enforcement and cross-tenant evidence denial are demonstrated.
- Evidence isolation is proven with real sessions and actual routes; live status is reported honestly.

#### 13. Risks and unresolved decisions

- The Box developer app, scopes, redirect URL and encryption key are external prerequisites. Without them live acceptance remains pending.
- Revocation and retention of already-imported evidence must be approved as product policy.
- Box API behaviour may differ from provider doubles; do not claim live parity until checked.

#### Migration and rollback

Disable Box routes behind the integration flag on staging and production-compatible builds; stop Box jobs. Rotate any suspect key/token and revoke at the provider where possible. Preserve tenant evidence; never revert to the shared connector as a fallback. Rollback of schema changes must keep encrypted token records inaccessible rather than exposing them.

---

### Slice 8 — Authorized Gemini processing and per-workspace budgets

#### 1. Objective

Allow Gemini only with per-workspace consent, an approved provider configuration, a measured usage attribution and enforced workspace budgets. Keep manual workflows intact when it is unavailable.

#### 2. User journey

A verified owner explicitly consents to a stated processing policy and starts a model-assisted profile extraction. The request is reserved against A's limit, uses A's budget attribution and at most the approved amount. When A's budget is exhausted or consent is withdrawn, the request is blocked with a clear manual alternative. B's balance and data are untouched.

#### 3. Existing implementation findings

Gemini is optional but uses a platform-global connector with no per-workspace consent ledger, atomic reservation or enforced budget. Slice 5 intentionally left all model calls disabled. The Fly connector's free allowance and spend conditions have not been confirmed for this usage.

#### 4. Files and modules affected

- `src/integrations/gemini`, gateway/policy code and the extraction adapter.
- Profile extraction route/UI, usage records, quota/budget settings in the workspace/admin paths.
- Provider configuration, test doubles and a metering/usage report.

#### 5. Database changes

- Add workspace consent records with policy version, actor, timestamp and withdrawal state.
- Add budget definitions (unit, period, limit and reset policy), atomic reservations and a usage ledger carrying workspace, provider, model, operation, units, request ID, outcome and timestamps.
- Use transactions/locking so concurrent requests cannot each consume the last remaining allowance. Make retries idempotent and distinguish reserved from completed/failed usage.
- RLS and composite tenant keys apply to all records; provider configuration and keys remain platform-scoped and server-only.

#### 6. Dependencies

- Accepted Slice 7 is not required by Gemini itself, but the isolation gate and Slice 5 manual profile are. D4/D9 and explicit spend authorization are mandatory.
- A verified Gemini connector route/allowed credentials, confirmed free/paid terms and approved budget defaults. Live calls are a separate approval.

#### 7. Implementation checklist

- [x] Before provider contributions are used in live functionality, map their imported opportunity and observation identifiers to PostgreSQL IDs while preserving the original legacy values for auditing. Add resolved, already-mapped and unresolved reference coverage. This follow-up was recorded when Batch 2B was accepted; it is not resolved by Slice 3.
- [x] Implement consent capture/withdrawal before the first call and recheck at request time.
- [x] Add budget reservation, release/settlement, idempotency and attribution under one transaction.
- [x] Implement policy gating, provider/route allowlist and safe failure handling with manual fallback.
- [x] Display remaining/used budget and blocked/error states without exposing provider secrets.
- [x] Keep the feature disabled by default; no background or scheduled model calls.
- [x] Add a usage report that lets the platform operator allocate costs without seeing tenant content.

#### 8. Acceptance criteria

- **AC-8.1:** No live model call occurs without current workspace consent, an allowed route and an available budget.
- **AC-8.2:** A and B usage is attributed to its own workspace and B cannot view/change A's usage or balance.
- **AC-8.3:** Concurrent requests cannot exceed the configured budget; retries do not double-charge.
- **AC-8.4:** A provider failure or cancellation does not record phantom completed usage and manual entry remains available.
- **AC-8.5:** Withdrawing consent blocks further calls immediately; policy-version changes are recorded.
- **AC-8.6:** No raw provider key or customer prompt is written to logs; provider calls leave the platform only through the authorized gateway.
- **AC-8.7:** Any live verification is measured against an approved cap and labelled separately from mocked tests.

#### 9. Automated test requirements

- Consent-denied, budget-zero, exhausted, concurrent, retry and provider-failure cases against real Postgres.
- A/B HTTP tests for consent/usage isolation and profile requests; the model gateway is a labelled double unless a live check is authorized.
- Ledger reconciliation: reserved + completed + failed totals equal recorded usage and no workspace balance is changed by another workspace.
- A network spy proves disabled flags cause no model call.

#### 10. Verification commands

- `npm test -- tests/integration/gemini-consent.test.ts tests/integration/gemini-budget.test.ts`
- `npm run typecheck`
- `npm run build`
- The profile-extraction browser journey with a provider double; run the live check only after approval and report the actual number of requests.

#### 11. Security considerations

- Never treat global Gemini access as customer consent. Do not send confidential documents without an approved data policy.
- Enforce server-side limits; a UI-only limit is insufficient. Keep keys in the connector/platform secret store and redact output/logs.
- Distinguish workspace consent from platform operator approval and provider terms. Provide a withdrawal and disable path.

#### 12. Definition of done

- Model use has provable consent, budget, attribution, concurrency protection and manual fallback.
- No live spend or provider call is claimed without the separate authorized checkpoint.

#### 13. Risks and unresolved decisions

- D9 budget period/defaults, unit definitions, retention and actual pricing are pending; no default is authorized.
- Free allowance/terms may not cover production use. If paid use is not approved, leave Gemini disabled and ship manual entry.
- Provider model changes and availability require an operator-reviewed fallback.

#### Migration and rollback

On a defect, disable the model path and leave the manual workflow active. Keep the usage ledger; reverse only clearly recorded unsettled reservations with an audit trail. Do not delete consent/usage history or switch to a global fallback. A staging restore is allowed; a production restore must follow Section 6.

---

### Slice 9 — Tenant-aware scheduling, jobs and notifications

#### 1. Objective

Run background work for the correct workspace with durable leases, retry safety and tenant-scoped notification delivery. Do not enable schedules before this slice passes.

#### 2. User journey

A's discovery job is queued and later claimed by a worker with only A's context. A's job updates and notifications affect only A. B cannot read, retry or mutate A's job. Email is sent only to an email that has been verified for that account, and only while consent/suppression rules allow it.

#### 3. Existing implementation findings

`src/instrumentation.ts` starts an embedded worker. Jobs currently use SQLite transactions, synchronous leases and workspace-unaware connections. Notifications share an outbox with the job system. Resend is not connected.

#### 4. Files and modules affected

- Scheduler, job store/worker, retry/backoff and lease code; discovery and opportunity entry points.
- Notification outbox/delivery adapter and preference/suppression checks.
- Server configuration for worker credentials and feature flags.

#### 5. Database changes

- Store jobs with workspace/owner, type, idempotency key, payload envelope, status, attempts, next-eligible time, lease owner and lease expiry.
- Claim with `FOR UPDATE SKIP LOCKED` and a bounded transaction; set the job's tenant context before any domain read/write. On completion, update only the workspace-owned job. Add foreign-key/RLS constraints.
- Move outbox dispatch into the same tenant-aware path. Record notification type, recipient, consent/suppression status, message ID, retry outcome and timestamps without storing credentials.
- Keep schedules disabled until the gate; migration must not start jobs for customers who have not opted in.

#### 6. Dependencies

- Accepted Slices 4 and 6; all relevant Box/Gemini gates for job types that use them.
- Resend connector and verified sender domain for live email. A test delivery sink is labelled mocked.

#### 7. Implementation checklist

- [ ] Replace SQLite leases with PostgreSQL claims and a configurable worker poll; ensure a single job instance is claimed once.
- [ ] Carry tenant context from claim through retries and completion; reject missing/ambiguous context.
- [ ] Enforce per-workspace schedule consent/settings and check feature flags at execution time.
- [ ] Add idempotent completion, bounded retry, poison-job handling and cancellation.
- [ ] Implement suppression before email send, plus verified-address-only delivery and a generic opt-out.
- [ ] Keep scheduled discovery disabled in staging until acceptance; use manual job triggers for demonstration.

#### 8. Acceptance criteria

- **AC-9.1:** A's job is claimed and completes under A's workspace; B's data is never read or modified by it.
- **AC-9.2:** Concurrent workers cannot process the same job twice; after a crash the lease can be recovered without duplicate effects.
- **AC-9.3:** Cross-tenant job/outbox reads, retries, cancellations and payload IDs fail; RLS and composite constraints cover the tables.
- **AC-9.4:** No email is sent to an unverified address or a suppressed/opted-out customer; the consent check is immediately before dispatch.
- **AC-9.5:** A failure produces a bounded retry, then a recorded terminal state; it does not create duplicate notifications.
- **AC-9.6:** Workers are disabled by default and receive only the server-side least-privilege configuration needed for their operation.
- **AC-9.7:** Live delivery is reported separately from mocked delivery tests.

#### 9. Automated test requirements

- Postgres lease/concurrency tests: multiple workers, expired lease, crash, retry and idempotency.
- A/B job isolation tests that inspect both result and target rows; includes direct job IDs and payload manipulation.
- Outbox tests for verified/suppressed recipients and provider failure; use a labelled delivery double by default.
- A smoke run with the worker started behind its flag, then disabled.

#### 10. Verification commands

- `npm test -- tests/integration/postgres-jobs.test.ts tests/integration/postgres-notifications.test.ts`
- `npm run typecheck`
- `npm run build`
- The staging job/notification browser journey; a manually approved live email check only where a verified sender exists.

#### 11. Security considerations

- The session/worker configuration must not accept a tenant ID from a job payload as sole proof of access. Derive context from the claimed job's verified workspace and revalidate ownership.
- Encrypt or minimise sensitive payloads. Never log email bodies, keys or recipient content.
- Use worker-specific least-privilege DB access; do not grant the migration role.

#### 12. Definition of done

- Durable Postgres claims, tenant-bound execution, retry safety and notification consent are demonstrated.
- Schedules remain off until all job types used are gated; the report states mocked vs live delivery.

#### 13. Risks and unresolved decisions

- Schedule defaults and automatic activation require PM approval.
- Resend account/domain limits and bounce/complaint processing are external prerequisites.
- A claimed job can be long-running; transaction boundaries must not hold locks during provider calls.

#### Migration and rollback

On failure, disable scheduling and worker intake, let active leases expire, preserve terminal evidence and restore a prior compatible app. Never process the old SQLite queue in parallel with Postgres. Production recovery follows Section 6.

---

### Slice 10 — Platform administration and operational controls

#### 1. Objective

Provide a separately authorized platform-operator capability for service operations without making customer content readable to the operator or allowing a customer to promote themselves. This does not enable public service access.

#### 2. User journey

The platform operator signs in through the admin boundary, sees aggregate service and workspace status, can suspend a workspace or adjust an approved quota, and sees an audit entry for the action. The operator cannot open a customer's profile content or impersonate a customer. A customer session cannot reach this area.

#### 3. Existing implementation findings

The current product has owner auth but no platform-admin identity, role separation or admin UI. The existing single-owner setup command is not a platform-admin policy. Session and throttling behavior can be reused.

#### 4. Files and modules affected

- A separate `/admin` route group, admin authentication/authorization and operator UI.
- Server-only admin commands, audit records, service/workspace status and quota controls.
- Deployment/operator configuration; no tenant content editor.

#### 5. Database changes

- Add platform-admin identities/roles separate from workspace memberships and a protected bootstrap record or role. No self-promotion endpoint.
- Add operational metadata for workspace status, suspension and approved limits; record actor, action, target, reason, request ID and timestamp in an append-only audit.
- Tenant-content reads for customers remain under membership/RLS. Admin operations use restricted projections or server-side counts; do not grant the admin role general customer-content access by default.
- Keep admin sessions distinct from customer sessions and revocable independently.

#### 6. Dependencies

- Accepted Slices 1–9 as relevant; explicit D8 and an operator-selected admin identity.
- A PM decision on MFA, support access, retention and the provider budget policy. No automatic admin via customer signup.

#### 7. Implementation checklist

- [ ] Add admin-only sign-in/bootstrap and role checks; reject customer sessions.
- [ ] Add audited workspace status, service health and approved quota operations.
- [ ] Expose only aggregate/non-content views; no impersonation, password viewing or direct database console in the UI.
- [ ] Add CSRF, throttling, re-authentication for destructive actions and a clear audit view.
- [ ] Document break-glass recovery separately; it requires operator controls and does not bypass RLS in normal request code.

#### 8. Acceptance criteria

- **AC-10.1:** A customer cannot read or change admin routes by URL, ID or payload; the admin boundary is separately authenticated.
- **AC-10.2:** The operator can suspend a workspace and view auditable service/usage status without viewing its profile or evidence content.
- **AC-10.3:** No API or signup path can grant the platform-admin role; bootstrap is operator-only and audited.
- **AC-10.4:** Destructive operations require explicit confirmation and create an immutable actor/target/reason record.
- **AC-10.5:** A suspended workspace cannot run jobs, sign up another owner or use its disabled integrations, while its data remains isolated and retained per policy.
- **AC-10.6:** Access to tenant data remains governed by RLS/membership in normal operations; any approved support exception is explicit, temporary and audited.

#### 9. Automated test requirements

- Real HTTP tests for admin/customer boundaries and CSRF/throttling on admin actions.
- Role-bootstrap tests and an audit-record assertion for every state change.
- Cross-tenant/suspension tests with two customers; ensure no tenant content is shown in the operator views used for support.
- A test that a failed admin auth cannot be converted to a customer or admin session.

#### 10. Verification commands

- `npm test -- tests/integration/postgres-admin.test.ts`
- `npm run typecheck`
- `npm run build`
- The admin-only browser journey against staging; production access requires a separate operator approval.

#### 11. Security considerations

- Admin is a high-value boundary; require the PM-approved MFA/session policy and avoid putting admin access in a customer session.
- Do not provide impersonation, tenant-content browsing or password reset by viewing secrets. Break-glass needs dual control and audit.
- Audit logs contain identifiers and reasons, not customer content or credentials.

#### 12. Definition of done

- Admin can perform only the approved operational actions; customers have no admin path; all actions are audited and content isolation is preserved.
- No production admin account or secret is created by the plan itself.

#### 13. Risks and unresolved decisions

- Platform-admin policy, bootstrap owner, MFA and support access require explicit D8 approval.
- Suspension semantics for data retention and billing must be agreed before launch.
- A DB operator with owner/BYPASSRLS can bypass application policy; operational access must be tightly controlled outside the app.

#### Migration and rollback

Staging-only admin capabilities can be disabled without touching customer data. If an admin schema change needs rollback, keep audit records and access restrictions; never disable RLS to roll back. Production admin activation is part of the operator-approved launch, not this slice.

---

### Slice 11 — Production deployment, recovery rehearsal, controlled cutover and public-launch enablement

#### 1. Objective

Move production from SQLite to PostgreSQL with verified data, prove a post-write recovery path, enable monitoring, and make public signup/live providers separately operator-approved. This is the only slice allowed to change the public production database.

#### 2. User journey

The operator completes a maintenance-window cutover. Existing owners sign in and find their data. The operator observes healthy app/worker/queue signals, performs a restore drill into a separate branch with a post-snapshot record, and can reverse an application deployment without losing Postgres writes. After the cutover and a review of the approved feature list, a separate action enables public registration.

#### 3. Existing implementation findings

Production still runs one Fly Sprite with durable SQLite and an embedded worker. The existing SQLite backup scripts are not a Postgres recovery plan. Neon point-in-time recovery and the required production roles/secrets must be confirmed; Box, Gemini, Resend and admin boundaries may still be awaiting live authorization.

#### 4. Files and modules affected

- Production deployment configuration, start/worker commands, server-only Postgres secret and migration command.
- Health endpoint, structured logging, alert rules and operator runbook.
- ETL/import verifier, restore/reconciliation scripts and release checklist; backup configuration.
- `package.json` and runtime cleanup of SQLite code after the retention period. Final docs and acceptance report.

#### 5. Database changes

- Apply the complete verified migration history to a production Neon branch. Confirm final schema, roles, RLS/force policies, composite foreign keys and indexes.
- Run the final ETL only after a write freeze; compare counts, keys, relationships and content digests. Production app/worker roles remain least-privilege.
- Establish the approved recovery point and retention capability. Verify a restore into a separate branch, including a record written after the snapshot, and record observed recovery time and any excluded rows.
- Keep the SQLite snapshot read-only as a historical artifact. After the approved retention period and restore drill, remove the runtime SQLite path and dependency.

#### 6. Dependencies

- Accepted Slices 1–10 and the PM decisions needed for launch.
- Neon production branch and roles, maintenance window and an identified operator.
- Approved live credentials for any provider in the launch scope; a verified Resend sender for public signup; Box developer app; Gemini spend authorization. Unapproved providers remain disabled.
- Agreed public feature list and explicit approval of the launch checklist.

#### 7. Implementation checklist

- [ ] Record the maintenance window, rollback authority and public-feature list; keep signup disabled during cutover.
- [ ] Freeze production writes and outbound jobs; take and verify the final SQLite snapshot.
- [ ] Apply the schema, run the ETL/verifier and record the reconciliation report.
- [ ] Switch app and worker to the production Postgres secret; re-enable only after smoke checks pass.
- [ ] Verify the existing owner sign-in, A/B isolation, verified-email path, jobs, provider gates and public-feature visibility.
- [ ] Add health checks for app, database, worker and queue freshness; configure a responsible alert recipient.
- [ ] Rehearse the code rollback against the preserved schema and the PITR restore into a new branch; record RPO/RTO.
- [ ] Obtain a separate operator approval before public signup and any live provider are enabled. Turn on each only with its own evidence.
- [ ] After the approved compatibility/retention window, remove SQLite runtime imports, production path, backup scripts and the dependency.
- [ ] Update README, runbooks and the final report with exact URLs, approvals and provider status. No secret values in the report.

#### 8. Acceptance criteria

- **AC-11.1:** The imported production data matches the validated snapshot with zero unexplained count, key, relationship or digest differences.
- **AC-11.2:** An existing owner can authenticate and use the retained features after cutover; a new user cannot exist until public signup is separately enabled.
- **AC-11.3:** A and B simultaneous-session and cross-tenant attacks pass against production configuration.
- **AC-11.4:** The restore drill authenticates a Postgres record written after the backup and proves the documented recovery point. The observed RPO/RTO meet the approved targets.
- **AC-11.5:** The old Monday SQLite snapshot cannot be used as a rollback after new production writes without the Section 6 reconciliation procedure.
- **AC-11.6:** Health/monitoring covers app/database/worker/queue, and an alert route is owned by the operator.
- **AC-11.7:** Public signup is disabled until a separate, recorded approval after the cutover and feature review; no live provider is enabled merely because the code is deployed.
- **AC-11.8:** Production request/worker paths do not read or write SQLite; after the retention window the runtime dependency is gone.
- **AC-11.9:** No database, provider or encryption credential appears in source, client responses, UI or logs.

#### 9. Automated test requirements

- Full Postgres suites, auth, import, isolation, jobs and provider doubles pass against a production-like staging branch before cutover.
- Post-cutover smoke tests use real HTTP sessions for sign-in, workspace access, A/B denial, job processing and feature-flag visibility.
- A restore drill into a separate branch includes a post-snapshot record; a verification command compares the chosen recovery point and reports the data-loss window.
- A rollback rehearsal demonstrates the previous app version works with the preserved schema without dropping writes.
- Live provider checks are run only with approval and are reported separately; missing credentials are “unverified.”

#### 10. Verification commands

- `npm test`
- `npm run typecheck`
- `npm run build`
- The production-configuration smoke suite, migration/ETL verifier and restore drill through the documented runbook.
- Health and queue checks using the deployed URL; report operator-confirmed results without printing secrets.

#### 11. Security considerations

- Store production secrets in the deployment platform; use least-privilege roles and never the Neon API key or migration owner in the app runtime.
- Keep the SQLite snapshot encrypted and access-controlled; destroy it under the approved retention policy.
- Require explicit operator confirmation for production migration, public signup, provider live access and any data restore. Log the actor and authorization, not sensitive payloads.
- Rollback must preserve the Postgres writes; do not use a stale SQLite snapshot as a shortcut.

#### 12. Definition of done

- Production runs only on PostgreSQL with a verified cutover, healthy monitoring and a demonstrated post-write recovery procedure.
- Public signup and live providers have separate recorded decisions and status.
- The runtime SQLite path is removed after the approved window; the report contains exact commands, tests, observed recovery results, limitations and tenant-isolation evidence.

#### 13. Risks and unresolved decisions

- Cutover needs an outage/write freeze; duration and communication require approval.
- Neon availability, plan limits, backup retention, RPO/RTO and costs must be approved; a backup is not a guarantee until restored.
- Live Box/Gemini/email credentials and terms may not be ready. Their disabled state must not block cutover of unrelated safe features, but it does block claiming those features are live.
- A return to SQLite after new writes requires reconciliation and is not a default rollback.
- The retention/destruction date and who may authorize an emergency exception require approval.

#### Migration and rollback

Follow Section 6 exactly. Before the first production Postgres write, rollback means redeploy the old app with the frozen SQLite snapshot. After the first write, preserve Postgres, use a schema-compatible app rollback or a verified PITR restore, and report the actual recovery point and data loss. Return to SQLite only after a separately approved reconciliation of post-cutover writes; a stale snapshot restore is prohibited.

---

## 10. Release gates and feature flags

The following are separate approvals. None implies the next.

| Gate | Scope | What it authorizes | What it does not authorize |
|---|---|---|---|
| G0 | Plan and decisions | Planning acceptance; named decisions can be recorded separately | Any implementation or production change by itself |
| G1 | Slice 1 | Staging Postgres auth/workspace journey only | Production cutover or public signup |
| G2A | Slice 2, batch 2A | Verified staging import and parity for workspace/profile/track data; explicit PM acceptance | Batch 2B or public multi-tenancy |
| G2B | Slice 2, batch 2B | Verified staging import/parity for evidence, opportunities and job state after G2A; explicit PM acceptance | Slice 3 or public multi-tenancy |
| G3 | Slice 3 | Staging registration and email verification demo | Production signup |
| G4 | Slice 4 | Isolation/security gate for delivered domains | Public signup, Box/Gemini/jobs |
| G5 | Slices 5–8 | Cheapest conditional module gates; manual profile/tracks then Box/Gemini as approved | Public launch of an unverified provider |
| G6 | Slice 9 | Tenant-aware jobs and notification delivery with live provider approval if recorded | Production cutover by itself |
| G7 | Slice 10 | Admin operations within the approved policy | Impersonation, tenant-content access or public signup |
| G8 | Slice 11 | Production cutover after acceptance and restore rehearsal | Public signup or live providers without the next recorded action |
| G9 | Post-cutover activation | Explicit operator approval of the public feature list, public registration, and any live provider | A blanket approval of unlisted features |

- Public signup is off in production until G9. The staging flag exists only for acceptance and must not be copied into production config.
- The UI hides or visibly disables modules whose gate has not passed. Hidden routes are still denied server-side.
- A feature that is not tenant-safe, tested and individually approved must be off at public launch. It cannot be “coming soon” in an enabled account path.

## 11. Required acceptance evidence map

| Required proof | Where it is verified |
|---|---|
| A and B register independently and receive separate workspaces | S3, AC-3.1–AC-3.4; verified in production configuration at S11 |
| A and B stay signed in simultaneously | S3, AC-3.1; S4 and S11 production smoke |
| Access rejected after changing URLs, IDs or payloads | S4, AC-4.1–AC-4.5; repeated for Box/jobs in S7/S9 and production in S11 |
| Profiles and tracks cross-tenant protected | S4; S5 and S6 |
| Evidence, opportunities, jobs and integrations cross-tenant protected | S4; S7 for Box evidence and S9 for jobs |
| Box credentials/files remain customer-isolated | S7, AC-7.1–AC-7.7 |
| Jobs run under the correct workspace | S9, AC-9.1–AC-9.3 and AC-9.5 |
| Gemini use is attributed and limited per workspace | S8, AC-8.1–AC-8.5; live separately verified |
| Migrations work on fresh and existing databases | S1, AC-1.1; S2, AC-2.1; S11 |
| Existing data survives migration | S2, AC-2.1–AC-2.2 and AC-2.6; S11, AC-11.1 |
| Batch 2A is independently accepted before 2B | S2, AC-2.9 and gates G2A/G2B |
| Legacy IDs are preserved or mapped without ambiguity | S2, AC-2.5; Section 6 identifier rules |
| Staging data is access-controlled and deleted under policy | Section 7; D12; Slice 2 access/deletion checks |
| Concurrent registration/database operations are safe | S2, AC-2.7; S3, AC-3.4; S4 pool test; S8 budget test; S9 lease test |
| Recovery protects post-cutover writes | S11, AC-11.4–AC-11.5; Section 6 policy and drills |
| Public signup cannot expose unsafe features | S3 AC-3.7; S4 AC-4.7; S11 AC-11.3, AC-11.7 and G9 |

These proofs use real PostgreSQL and real application routes/sessions. Provider-specific tests are mocked unless explicitly reported as live verification.

## 12. External-authorization checklist

These items are not code defects; they require an operator or the platform owner. They must not be pasted into the repository or chat.

| Item | Needed for | Current status |
|---|---|---|
| Connect the Fly Neon connector and authorize the project/branch; provision separate app/migration/maintenance roles and server secrets | Slices 1–11 | Connector available but not connected |
| Production and staging Neon branches; approved plan, retention and RPO/RTO | Slices 1, 11 | Needs operator approval |
| Box developer app, OAuth scopes, redirect URL, client secret and token-encryption key | Slice 7 live verification | Needs authorization |
| Gemini connector route/credentials and spend approval | Slice 8 live verification | Must be confirmed; no spend approved by this plan |
| Resend connector and verified sender domain | Slice 3 live email; Slice 9 live notifications; public launch | Not connected |
| Production Fly Sprite deployment and maintenance window | Slice 11 | Current deployment exists; cutover window needs approval |
| Platform-admin identity, MFA/support policy and bootstrap owner | Slice 10 | Must be chosen and approved |
| Public launch feature list and signup enablement | After Slice 11 | Requires separate operator approval |

## 13. Approval and delivery protocol

1. The PM reviews this revision and explicitly records approval or corrections, including the decisions in Section 2. Approval of the plan does not automatically approve unresolved product decisions.
2. After required decisions are explicitly approved and staging credentials are authorized, implement **Slice 1 only**, then stop for PM review. Do not begin Slice 2, batch 2B, or later work without the applicable recorded acceptance.
3. For each slice report: commit SHA, implemented functionality, satisfied acceptance criteria, exact test results, typecheck/build results, remaining limitations and evidence that A and B cannot access each other's data through changed URLs, IDs or payloads.
4. Do not start the next slice until the previous one is accepted. Any new migration, external credential or production change needs its own approval where specified.
5. Report live and mocked verification separately. “Not tested” is never reported as passed.



