> **Historical record (PostgreSQL cutover planning).** The cutover and SQLite removal are complete. `POSTGRES_STAGING_ENABLED`, SQLite imports and the `/api/stage/*` API described in this record no longer exist. PostgreSQL is the only active database. These documents are not current runbooks. See [README](../../README.md) and [docs/sqlite-removal.md](../../docs/sqlite-removal.md).

# Batch 2B review evidence — evidence, opportunities, documents, discovery, usage and jobs

Status: **PM accepted Batch 2B. Slice 2 is closed. Slice 3 is authorized.**
This is the 2B checkpoint only; its acceptance does not enable public registration
or any live provider path.

## Authorization and boundary

Batch 2A was accepted on 2026-12-30 after the authorized Neon staging
verification, and that acceptance authorized batch 2B. The exact table inventory
is in [the 2B inventory](slice-2b-inventory.md): 23 PostgreSQL tables covering
evidence, lineage, review flags, opportunities, discovery, generated documents,
provider policy/cache/readiness, usage, and job/run/outbox state.

Deliberately excluded: schedules, agent runtime, notification delivery, Box
authorization and uploads, contacts, pipelines, activities, follow-ups,
reminders, stage confirmations, outcomes, public registration and RLS. This
batch used synthetic local data only. No additional Neon resource, live provider
call, production change or production credential was used.

## What changed

- `0003_slice2b_records.sql` adds the 23 tables, non-null tenant ownership,
  composite tenant foreign keys and indexes. It remains additive to 2A.
- The 2B importer reads a read-only SQLite snapshot, rejects drift, preserves the
  full legacy row JSON, assigns deterministic workspace-scoped aliases, verifies
  counts and content digests, and runs under an advisory lock with a dry-run
  rollback path.
- The staging job-claim helper claims due work with `FOR UPDATE SKIP LOCKED`,
  skips other workspaces, and reclaims expired leases. It is exercised by tests
  only and is not wired to a worker or the staging UI.
- `/stage/records` is a server-rendered, read-only inspection page for imported
  evidence, opportunities, documents, jobs, runs, provider policies, usage,
  outbox state and review flags. It is behind the staging flag and stage login.
- The 2A review finding was fixed: the login form now submits with POST, so
  blocking JavaScript cannot put a credential into a GET URL.

## Import evidence

The disposable browser seed imported one synthetic workspace through both
accepted 2A and new 2B importers. The 2B report verified all source and target
counts and digests, with this exact table coverage:

| Table | Source | Target |
| --- | ---: | ---: |
| evidence_files | 1 | 1 |
| evidence_items | 1 | 1 |
| fact_evidence | 1 | 1 |
| review_flags | 1 | 1 |
| opportunities | 1 | 1 |
| opportunity_tracks | 1 | 1 |
| source_observations | 1 | 1 |
| business_signals | 1 | 1 |
| provider_contributions | 1 | 1 |
| generated_documents | 1 | 1 |
| generated_document_facts | 1 | 1 |
| packets | 2 | 2 |
| document_revisions | 1 | 1 |
| provider_policies | 1 | 1 |
| provider_cache | 1 | 1 |
| connector_readiness | 1 | 1 |
| usage_ledger | 1 | 1 |
| jobs | 1 | 1 |
| runs | 1 | 1 |
| run_jobs | 1 | 1 |
| run_steps | 1 | 1 |
| outbox | 1 | 1 |
| worker_leases | 1 | 1 |

That is **24 rows across 23 tables**, with identical source and target counts.
The importer reported `evidenceLinks: { linked: 1, alreadyLinked: 0, unresolved: 0 }`,
linking the accepted 2A `profile_facts` row to the imported evidence item.

The integration fixture independently proves:

- all 23 tables and all 23 digests;
- **0 preserved**, **17 assigned UUIDs**, **17 aliases created**, **0 collisions**;
- packet parent linking and run-step relationship preservation;
- a second import is idempotent with no new aliases or duplicate rows;
- a dry run verifies counts and rolls back;
- two simultaneous imports serialize under the advisory lock; one creates the 17
  aliases and one creates none, with no row loss or duplication;
- a target row changed after import is refused rather than overwritten.

## Verification results

Environment: disposable local PostgreSQL 16 on `127.0.0.1`; synthetic fixtures
only. Browser checks ran against a local Next.js dev server with
`POSTGRES_STAGING_ENABLED=true`.

- `tests/integration/postgres-import-2b.test.ts`,
  `tests/integration/postgres-migrations.test.ts` and
  `tests/integration/postgres-job-claims.test.ts` — **16 passed in 3 files**
  (5 import, 7 migration, 4 job-claim).
- Full `npm test` with `TEST_DATABASE_URL` — **420 passed in 87 files**.
- `npm run typecheck` — passed.
- `npm run build` — passed; `/stage/records` is emitted as a dynamic route and
  the production application remains on SQLite.
- Playwright `tests/e2e/postgres-stage-2b.spec.ts` — **1 journey passed**. It
  signs in, opens the imported records, sees evidence, opportunities, documents,
  queued jobs/runs and a disabled provider policy, records no external browser
  requests, and returns to workspace settings.
- Playwright `tests/e2e/postgres-stage-profile.spec.ts` — **1 accepted 2A
  journey passed** again on a fresh disposable 2A database after the login fix.
- Playwright blocked-JavaScript login regression — **1 passed**. It submits with
  POST, asserts an empty query string, and asserts the fake password is absent
  from the request URL.
- Screenshot: `screenshots/postgres-2b-imported-records.png`.

The browser journey found the provider policy `synthetic` with `ENABLED = no`
and `CONNECTION = disabled`. No worker was started, no provider was called, no
schedule was enabled, and no notification was delivered.

## PM review status

The PM reviewed the local 2B evidence and recorded: **“PM approval — Batch 2B
accepted. Slice 2 closed. Begin Slice 3 immediately.”** This closes the Slice 2
checkpoints. It does not approve production cutover, public registration or any
live provider.

Follow-up for the provider slice: imported provider contributions currently
preserve the source opportunity and observation identifiers as raw parsed JSON.
Before those contributions are used by live functionality, map the opportunity
identifier to the PostgreSQL opportunity ID and the observation identifier to
the PostgreSQL source-observation ID, while retaining the original legacy values
for auditing. Add coverage for resolved, already-mapped and unresolved
references. This is deliberately not being silently remapped in Slice 3.

## Acceptance criteria mapped to this checkpoint

| Criterion | Evidence |
| --- | --- |
| AC-2.5 (both) deterministic IDs, scoped aliases, repeat imports | Import mapping, alias and idempotency tests; existing 2A alias tests remain in the full suite. |
| AC-2.6 (2B) all tables import; owner can inspect evidence, opportunities and queued work | 24 rows across 23 tables, exact counts/digests, and the passing read-only browser journey. |
| AC-2.7 (2B) concurrent imports/jobs preserve relationships and do not lose or duplicate rows | Simultaneous-import test and concurrent `SKIP LOCKED` job claims. |
| AC-2.8 (both) production unchanged; no production secret or traffic; scheduling/providers disabled | Local synthetic runs only; no external browser requests; disabled provider policy; no worker wiring. |
| AC-2.9 recorded PM acceptance gates | 2A acceptance recorded. **2B acceptance is recorded**, closing Slice 2 and authorizing Slice 3. |

## Limits of this evidence

- No new Neon branch or resource was authorized or used for 2B. This is local
  PostgreSQL verification. The accepted 2A Neon evidence remains the prior
  staging record.
- PostgreSQL RLS is still deferred to Slice 4. Current enforcement is
  application-level workspace scoping plus composite tenant foreign keys.
- The job-claim helper is not connected to any worker, schedule or UI; no job
  executes in this batch.
- Provider contribution ID arrays are preserved as imported JSON and are not
  remapped; no live provider path consumes them.
- Staging exposes read-only inspection, not editing or generation of evidence,
  documents or opportunities.
- No public registration, Box authorization, Gemini call, notification delivery
  or production cutover is part of this batch.

## PM decision

- [x] Accept batch 2B and close Slice 2.
- [x] Authorize Slice 3 (only after accepting 2B).
- [ ] Request changes (attach the finding).
- [ ] Reject.

PM decision recorded: “PM approval — Batch 2B accepted. Slice 2 closed. Begin
Slice 3 immediately.” Slice 3 therefore began under that recorded acceptance.
