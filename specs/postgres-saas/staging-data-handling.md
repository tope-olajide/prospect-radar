> **Historical record (PostgreSQL cutover planning).** The cutover and SQLite removal are complete. `POSTGRES_STAGING_ENABLED`, SQLite imports and the `/api/stage/*` API described in this record no longer exist. PostgreSQL is the only active database. These documents are not current runbooks. See [README](../../README.md) and [docs/sqlite-removal.md](../../docs/sqlite-removal.md).

# Staging data-handling policy — Slice 1 and batch 2A

Status: **proposed policy for D12 approval.** No real customer snapshot may be
imported into PostgreSQL under this policy until the PM approves D12 and a named
operator records the specific import authorization described below.

## 1. Scope and guiding rule

This applies to staging databases, import snapshots, import/ETL reports, access
logs and any local copy used for the PostgreSQL migration work. Production is
unchanged and remains on SQLite.

Use synthetic data by default. Use production-derived data only for a named
import, parity or recovery exercise where synthetic data cannot answer the
question, and only for the minimum window needed.

## 2. Data classes

| Class | Examples | Allowed use |
| --- | --- | --- |
| Synthetic | The legacy fixture, the E2E owner and profile, generated workspaces | Routine tests, browser checks, demonstrations and role verification. |
| Production-derived | A verified copy of a customer workspace, profile, facts, onboarding, tracks, owner credentials or other source rows | Only an authorized import/parity or recovery rehearsal, in an isolated staging branch, under this policy. |
| Operational metadata | Migration versions, row counts, identifier totals and SHA-256 digests | Approved import verification and audit. Treat reports as restricted evidence; digests can be used to compare content. |
| Credentials and secrets | Database URLs, role passwords, Neon API keys, provider keys, password hashes | Never print, commit, place in screenshots or send to the app browser. Store in the approved secret store. Use separate staging values. |

## 3. Authorization before a real snapshot

Before a production-derived snapshot is copied or imported, the named operator
must record all of the following:

1. The approved D12 decision and this policy version.
2. The source snapshot identifier, creation time, integrity result and why a
   synthetic fixture is insufficient.
3. The named people who can access the snapshot and the staging branch.
4. The dedicated staging project and branch, with no production traffic,
   production credentials or public registration enabled.
5. A separate migration/owner role and runtime role. The app receives only the
   runtime connection URL. The Neon API key and migration role never reach the
   app or browser.
6. The deletion date and the named operator responsible for deletion. The normal
   maximum is 14 days after the checkpoint or drill unless a named operator
   records a short extension.
7. The approved storage location for the snapshot and any encrypted local copy.

Without a complete record, the import is not performed. The local implementation
and tests use synthetic data only.

## 4. Handling rules

- Open the SQLite source read-only. Never modify the source snapshot for a
  rehearsal and never point a staging command at production.
- Keep one active staging copy. Do not create extra downloads, chat attachments,
  issue-tracker attachments or analytics uploads containing customer rows.
- Do not put imported content, password hashes, connection strings or source
  paths in application logs, error messages or screenshots. Import output is
  limited to counts, identifiers, digests and verification flags.
- Treat import JSON reports as restricted operational evidence. Capture them
  only in the approved audit location; do not forward them to general CI logs or
  external telemetry.
- Do not send live customer email or call customer provider accounts from
  staging. Provider and email operations remain disabled for this batch.
- Do not use production secrets in staging. Rotate or revoke a staging
  credential immediately if it is exposed.
- Restrict access to the staging URL and database to named operators where the
  hosting platform can enforce it.

## 5. Retention and deletion

| Item | Proposed retention | Deletion / evidence |
| --- | --- | --- |
| Production-derived staging branch | No more than 14 days after the checkpoint or drill that used it, unless a named operator records a short extension | Stop the staging app and worker, revoke its credentials, delete the branch and verify it is unreachable. Record the actor, time, branch and residual provider history. |
| Raw production snapshot | Only for the rehearsal window; no second working copy | Delete from the approved storage location and verify deletion. |
| Synthetic test branch or database | No more than 7 days after the relevant slice review, unless still needed for the next accepted slice | Delete with the test branch/database. |
| Import/ETL report | Metadata only; proposed 90 days | Delete under the audit-retention rule. |
| Access/audit log | No tenant content; proposed 30 days | Delete or expire under the approved logging policy. |

Deleting an active branch is not a claim of immediate erasure from provider
backups or history. Record Neon's residual retention period and prevent further
copies. Deletion is complete when the active copy is gone, credentials are
revoked and residual retention is documented.

Only a named operator may delete a staging branch or database. The deletion
command must target the named staging project/branch, never production. An
incident involving staging data triggers credential revocation, investigation
and an operator-approved recovery/deletion record without touching production.

## 6. Import controls

The 2A importer reads the snapshot singly, validates integrity and relationships,
and runs only inside a transaction under an advisory lock. It records counts,
identifier mapping totals, content digests and password-verification status. It
does not log row payloads or password hashes. The dry-run mode rolls back after
verification.

Re-import is an **initial-load/idempotency path, not a synchronization path**.
If any existing target row differs from the snapshot, the whole import is
rejected rather than overwriting the PostgreSQL change. To import a newer
snapshot, create a clean staging branch and record the new import authorization.
Do not bypass the guard with manual updates.

## 7. Pre-import checklist for an approved real snapshot

- [ ] D12, D1/D5 transition, D2 and D10 are approved and recorded.
- [ ] The operator authorization record is complete.
- [ ] The staging branch is dedicated and is not the production branch.
- [ ] Migration and runtime roles are separate; the runtime secret is the only
      database URL available to the app.
- [ ] The source was checksummed, opened read-only and its integrity check
      passed.
- [ ] Storage and deletion owner/date are recorded.
- [ ] Synthetic smoke tests have passed on the branch.
- [ ] The branch is deleted by the named operator after the approved window and
      the deletion record is retained.

Policy references: [Main plan section 7](tasks.md) and
[checkpoint decisions](checkpoint-decisions.md).
