# Batch 2A acceptance evidence — workspace, profile, onboarding and tracks

Status: **Local checkpoints accepted by the PM; final 2A acceptance pending.**
This is the 2A checkpoint only. Batch 2B has not started, and this is not “Slice 2
complete.” Final acceptance requires the authorized Neon staging verification.

## PM review status — 2026-12-30

The PM described the local evidence as provisionally satisfactory and requested:

| Review action | Current status |
| --- | --- |
| Separate reviewable Slice 1 and 2A commit SHAs | **Done.** Slice 1 is `14293131289d4f85845a993766e3bde3db912ab9`; batch 2A is `1073301522ec14eaf09de7f7fa0adbe556317a69`. |
| Protect re-imports from overwriting newer PostgreSQL changes | **Done.** Existing row content and update timestamps are checked; any drift aborts the import. Regression coverage includes all six mapped groups. |
| Record required product and infrastructure decisions | **Approved on 2026-12-30.** D1, the D5 legacy-username transition, D2, D10 and D12 were approved as recorded. See the decision record and its approval table. |
| Verify Slice 1 on a dedicated Neon staging branch with separate roles | **Pending operator authorization and cost confirmation.** No Neon branch or credential was created or used. |
| Repeat the 2A import and browser journey on that branch | **Pending the preceding Neon authorization and Slice 1 check.** |
| Document the data-handling policy before a real customer snapshot | **Approved as D12; synthetic data only for this verification.** No real customer snapshot was imported. |
| Narrow the Neon runtime role to required application permissions | **Done locally; Neon role check still pending.** Explicit grants replace blanket table/default grants. Runtime reads `legacy_aliases` only to resolve imported evidence IDs; it cannot write that mapping and cannot read `postgres_migrations`. See [the grant script](neon-runtime-role-grants.sql) and [the check](neon-runtime-role-check.sql). |

The latest PM review accepted the Slice 1 and batch 2A local checkpoints and left
final acceptance pending the authorized Neon run. The PM also approved the five
recorded decisions. The decision record, staging-data policy and Neon
verification procedure are linked from the sections below. Production remains
unchanged and batch 2B has not started.

## Scope delivered

- Legacy workspace and owner identity mapping into the Slice 1 PostgreSQL
  identity model, without inventing email addresses.
- `profiles` with legacy AI-processing consent.
- `profile_facts` with source/provenance fields and unconverted legacy evidence
  references.
- Resumable `onboarding_state`.
- Career, client, project and imported growth `tracks`, preserving preferences,
  scoring weights and search strategy.
- Real stage API and browser paths for profile edits, manual facts, fact
  decisions, onboarding progress/finish and track activation.

Not included in 2A: evidence and lineage, opportunities, documents, discovery,
usage, jobs/outbox state, scheduling, provider calls, public registration,
production deployment, and RLS release-gate attacks.

## 2A table inventory

| Table | Key and ownership | Relationship enforced |
| --- | --- | --- |
| `workspaces` (existing) | `id` UUID | Adds nullable `settings_json`; remains the tenant root. |
| `legacy_aliases` | Primary key `(workspace_id, entity_type, legacy_id)` | Every alias points at a UUID entity within the workspace; alias lookup is tenant-scoped. |
| `profiles` | `id` UUID primary key; one profile per workspace | `workspace_id` references `workspaces`; `(workspace_id, id)` is unique for composite references. |
| `profile_facts` | `id` UUID primary key | `workspace_id` references the tenant root; `(workspace_id, profile_id)` references the profile. |
| `onboarding_state` | `workspace_id` primary key | One state per workspace; JSON array/object type constraints and step range 1–4. |
| `tracks` | `id` UUID primary key | `workspace_id` references the tenant root; `(workspace_id, profile_id)` references the profile; `(profile_id, type)` is unique. |

`profile_facts.evidence_item_id` is reserved and remains null in 2A.
`profile_facts.legacy_evidence_item_id` retains the source reference for 2B.
Legacy sessions are not imported. The target identity tables also receive one
owner and one membership per imported workspace.

## Import evidence

Single-owner synthetic run, verified by the importer and then used for the
browser journey:

| Group | Source | Target |
| --- | ---: | ---: |
| workspaces | 1 | 1 |
| owners / credentials | 1 | 1 |
| profiles | 1 | 1 |
| profile facts | 1 | 1 |
| onboarding states | 1 | 1 |
| tracks | 1 | 1 |

Identifier totals for that run: **2 preserved**, **3 assigned**, **5 aliases
created**, **0 collisions**, **passwords verified**. The workspace and profile
used canonical UUIDs and were preserved; the owner credential, text fact ID and
text track ID received UUIDs. The import is safe to run again and resolves the
same target IDs.

Content digests from that run (the source IDs were generated for the disposable
fixture; they are not production IDs):

```text
workspaces          79258a13dd72aa5025c256cc86fb8a44a59b663bb3afda511f41834f541a139c
owners              aac243835231288e463d01195f7fe12e4ea670ee914c581a2cc0177755d03723
profiles            37bbd8064afffbbf5665bc672cab0be8f9130ff0ec39cb804088b0989948fea7
profileFacts        be54b2588426a6c2d8c5225c01449536c6d394bdf468eb24854a3cbff53d1fbd
onboardingStates    6f732a230506f885c484e16e3647f3f9a830fc87e282f6ff78132d035e443973
tracks              dbc7effc864b93cd0707c309a4ba6e831401bf489235cf5c194c832de40308bf
```

The three-workspace integration fixture additionally proves a pre-existing
workspace UUID collision is reassigned, a free canonical UUID is retained, a
non-UUID ID is assigned, one legacy fact text is scoped independently to two
workspaces, and a second import creates no new aliases and no duplicate rows.

## Verification results

- `npm run typecheck` — passed.
- `npm run build` — passed with the staging gate and database environment unset;
  the production build still targets the existing SQLite application.
- `npm test` with `TEST_DATABASE_URL` pointing at a disposable PostgreSQL 16
  database — **411 tests passed in 85 files**.
- `tests/integration/postgres-import-2a.test.ts` — 6 passed:
  verified dry-run rollback; counts, mapping, digests and username-only login;
  idempotent re-import; changed-target rollback guard; duplicate username
  rollback; unresolved relationship rejection. The guard test edits workspace,
  owner, profile, fact, onboarding and track rows in PostgreSQL and proves each
  re-import is rejected without overwriting the target values.
- `tests/integration/postgres-2a-api.test.ts` — 2 passed:
  session/CSRF and cross-workspace rejection; real profile, fact, onboarding and
  track review flow, including stale profile version rejection and preservation
  of existing weights/search strategy.
- `tests/integration/postgres-migrations.test.ts` — 7 passed, including a fresh
  baseline, a `0001`-only database upgraded by `0002`, tenant FK rejection,
  concurrent migration locking and checksum failure.
- Playwright `tests/e2e/postgres-stage-profile.spec.ts` — **1 journey passed**
  against the seeded local stage database, including a rerun after the re-import
  drift guard was added. It signs in with the imported
  username, sees the imported profile/track and legacy evidence reference,
  updates the profile, confirms a fact, activates a track, saves preferences,
  completes onboarding, reloads, confirms all four steps are complete and sees
  no “Mark step” or “Finish onboarding” controls.
- The browser run captured no request matching Gemini, Box or OpenAI endpoints.
  The stage 2A routes import no provider client and contain no signup or
  registration route.
- Local role-scoped verification — a disposable PostgreSQL 16 database used
  separate `pr_migrator` and `pr_runtime` login roles. With the migration role
  seeding/importing and the runtime role serving the app, the privilege check
  returned zero missing and zero unexpected rows. Runtime could not read
  `postgres_migrations`, could not create in `public`, and had no write
  permission on `legacy_aliases`; it retained only the read needed for fact
  resolution. Both the Slice 1 and 2A Playwright journeys passed under that
  restricted runtime role. This is local evidence, not the pending Neon run.
- Screenshot: `screenshots/slice2a-staging-profile-tracks.png`.

Runbook: `specs/postgres-saas/slice-2a-runbook.md`.

## Acceptance criteria mapped to this batch

| Criterion | Evidence |
| --- | --- |
| AC-2.1 (2A) inventory with no unexplained row/key/relationship differences; safe rerun | Import verifies six source groups against six target groups and six digests; dry-run rollback and idempotent re-import tests pass. |
| AC-2.2 (2A) legacy owner signs in and sees the imported profile, onboarding and tracks in the real UI | The passing Playwright journey and screenshot above. |
| AC-2.3 (2A) duplicate or conflicting identities stop with a report, not a merge | The duplicate username fixture fails and rolls back its workspace; the importer reports the conflict without logging secrets. |
| AC-2.4 (2A) no live provider call; manual paths work | Stage routes contain no provider call; the browser journey records no provider request and exercises the manual fact, profile, onboarding and track paths. |
| AC-2.5 (both) deterministic mapping; scoped aliases; ambiguous/unmapped references fail | Import tests cover preservation, collision reassignment, scoped aliases, repeat IDs and missing relationships. |
| AC-2.8 (both) production remains on SQLite; no production secret/traffic; scheduling/providers disabled | The build and all test commands used only local or synthetic data; no production connection or provider credential was used. |
| AC-2.9 recorded acceptance before 2B | **Pending.** The PM must accept this checkpoint before batch 2B starts. |

## Limits of this evidence

- Validation ran on a **local disposable PostgreSQL 16 cluster** with synthetic
  data. No Neon staging branch was contacted in this run. The Slice 1 and 2A
  local checkpoints are committed separately as reviewed, but the Neon
  migration, authentication, import and browser results are still outstanding.
- The local role-scoped check proves the explicit grants work for the current
  app paths; it does not replace checking the actual Neon roles and privileges.
- The production cutover, RLS enforcement and release-gate attacks are outside
  this batch and must not be inferred from this report.

## PM decision

- [x] Accept the Slice 1 and batch 2A local checkpoints (2026-12-30).
- [ ] Final acceptance after the authorized Neon staging verification.
- [ ] Authorize batch 2B.
- [ ] Reject or request changes (attach the finding).

Batch 2B must not start until final acceptance is recorded.
