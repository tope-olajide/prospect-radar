> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Hack-mas Sprites Migration and Delivery Plan

**Status:** Approved — implementation in progress  
**Review ID:** spec-plan-review  
**Date:** 2026-12-30  
**Requirements:** [requirements.md](requirements.md)  
**Related product specification:** [Prospect Radar product specification](../../docs/prospect-radar-product-specification.md)

## 1. Objective

Move Prospect Radar from a normal Fly Machine to a real Fly.io Sprite without weakening its current product behavior. Once the main experience is on the Sprite, prove the Box and Tavily connector workflows, add a real scheduled run, close the small evidence gaps that make the product easy to judge, and prepare a complete Hack-mas submission.

This is a migration and completion plan. It avoids rebuilding features that already exist. The requirements define what must be true; the detailed design and ordered coding tasks come after this plan is approved.

Operator procedure: [Fly Sprite deployment and recovery runbook](../docs/sprite-deployment-runbook.md).

## 2. Target architecture

```text
Judge / user
    │ HTTPS, application sign-in
    ▼
Sprite HTTPS service (app:3000)
    │
    ├── Next.js UI and API routes
    ├── Agent runtime and approval rules
    ├── Embedded worker
    ├── Persistent filesystem
    │   ├── SQLite database
    │   ├── generated files / extracted text
    │   └── run, approval, and evidence records
    │
    ├── connector gateway ──► Box     (read evidence, write and retrieve deliverables)
    │                   ├──► Tavily  (discovery search and extract)
    │                   ├──► Gemini  (approved generation, if connected)
    │                   └──► GitHub  (selected repository evidence, optional)
    │
    └── durable job queue

Fly.io Sprites automation ──wakes──► scheduled command ──► enqueues/claims work
                                               │
                                               └──► durable run result
```

The web application and the agent must execute on this Sprite. The existing Fly Machine is a temporary fallback. It is not part of the final architecture.

A single application process owns the embedded worker. A scheduled automation must either enqueue work for that worker or run through the same lease-protected worker path. It must not start a second independent ingestion loop.

## 3. Delivery gates and phases

### Gate 0 — Owner prerequisites

These are human-owned steps. Do not work around them by asking for raw provider keys or pretending a connector is connected.

1. **Use the owner's personal Fly organization** as the Sprite target. `fly sprites list -o personal` succeeds with the existing payment method. The shared organization `temitope-olajide-930`, which hosts the existing Fly Machine app, still requires its own payment method and is not the Sprite target.
   - The payment blocker is resolved for the personal organization by the owner.
   - Confirm the personal organization remains the Sprite target when provisioning begins.
2. Confirm that the existing Fly app is still the baseline being migrated.
3. Identify a dedicated Box demo account/workspace if available. If one is not available, prepare to show the broad-grant warning and use a limited folder in an existing account.
4. Decide the public GitHub repository and the social channel for the required post.

**Gate exit:** the organization can list or create a Sprite. The account choices and demo workspace are known.

### Gate 1 — Baseline and backup

1. Record the deployable commit and produce a clean build/test baseline. Do not conflate an existing passing unit test with a live service check.
2. Inspect the current Fly Machine, volume, and environment variable names. Do not print secret values.
3. Take a consistent SQLite backup. Prefer SQLite's backup or `VACUUM INTO`, not a live raw file copy. Record the file checksum and counts for users, workspaces, profiles, opportunities, evidence, approvals, agent runs, and documents.
4. Snapshot any locally generated files and configuration needed to restore the existing owner experience.
5. Confirm the current production login still works and record the existing URL as the fallback.

**Gate exit:** a verified restorable backup and a short baseline record exist. No production writes are changed yet.

### Phase 2 — Sprite foundation

1. Create one Sprite named `prospect-radar` in the organization with a small resource allocation appropriate for the single-user app. Proposed starting point: 2 vCPUs, 2 GB RAM, and a durable disk; adjust only for measured need.
2. Register the main application as an HTTP service on port 3000. Label the Sprite `app:prospect-radar` and do not apply an "allow all sprites" connector policy.
3. Install Node 22 plus the document dependencies used by the app, including poppler and Tesseract. Copy a versioned application package and install production dependencies.
4. Build the application on the Sprite. Set the data directory to a persistent path such as `/home/sprite/prospect-radar/data`; do not use `/data` unless that path is actually mounted.
5. Start the web service. Verify sign-in, health, a simple profile read, and a restart of the app process.
6. Take a checkpoint once the foundation is clean.

**Gate exit:** the Sprite's own service URL serves the app, login works, and a record written by the app remains after restart. The existing Fly Machine is still the public fallback at this point.

### Phase 3 — Migration and cutover

1. Stop or disable new writes on the Fly Machine so there is one writer. Keep its volume intact.
2. Move the SQLite backup and generated files to the Sprite's persistent data directory. Apply safe ownership and file modes.
3. Supply the environment values directly as Sprite environment values. Use the existing owner namespace; do not put secrets in source, documentation, Docker layers, or logs.
4. Open the Sprite application and compare critical record counts with Gate 1. Sign in, open an existing profile/opportunity/document, and perform a read-only agent query.
5. Start the Sprite-side worker only after confirming that no other worker can claim the same queue.
6. Run the migration smoke checks from the requirements. If they fail, stop the Sprite worker and roll back to the untouched Fly baseline.
7. Only after the required smoke and live checks pass, present the Sprite URL as the demo. Keep the old deployment stopped or clearly labelled as a fallback while testing continues.

**Gate exit:** existing data and the owner experience are available on the Sprite; the old deployment cannot write concurrently; rollback is still possible without data loss.

### Phase 4 — Live connectors

1. In the Fly dashboard, the owner connects Box and Tavily and grants access only to the `prospect-radar` Sprite or its narrow label.
2. From inside the Sprite, run connector discovery for Box, Tavily, Gemini, and optionally GitHub. Confirm the returned state and that the gateway URL is usable. Never paste credential values into chat or the repository.
3. Run an application health check and confirm that it shows real state transitions for missing, restricted, connected, and reauthorization-needed cases.
4. **Box live path:** use the dedicated demo workspace. Read a real file, extract evidence with its version reference, generate or draft from it, approve the write-back, upload the resulting file, and retrieve it later.
5. **Tavily live path:** run a real discovery query from an active track. Confirm normalized sources, publication metadata, usage accounting, and no synthetic results.
6. **Gemini, if available:** run one approved generation or extraction operation and confirm its output is labelled and reviewable. If it is unavailable, record the manual fallback state; do not mark it connected.
7. **GitHub, optional:** import one selected repository only if the connector is available and the feature adds useful evidence. Do not make it a prerequisite for non-technical users.
8. Record a redacted verification note: date, Sprite, provider, operation, expected result, observed result, and screenshot/file link where safe. Distinguish live checks from fixtures.

**Gate exit:** the mandatory connector operations are live-verified; optional connectors are either verified or honestly disabled.

### Phase 5 — Scheduled automation and continuity

1. Add the smallest scheduling command that invokes the existing discovery pipeline. It must create or advance durable work and respect budgets, leases, and idempotency.
2. Create at least one Sprites automation. It should wake the Sprite, run the command, and return to sleep if the automation woke it. Use the organizer's time zone rather than hardcoding one.
3. Do not put an all-powerful Fly API token into the Sprite merely to make in-app schedule editing work. The operator can create the automation through the CLI. Any later in-app schedule-write feature needs a separately scoped token and a documented security decision.
4. Test a manual trigger and the scheduled trigger against the same due work. Confirm one claim and one completion.
5. Suspend/sleep the Sprite, let the automation wake it, and verify the durable results after the run.
6. Update the readiness view with the latest automation run, run state, and outcome.

**Gate exit:** a real platform automation is recorded, has actually woken the Sprite, and produced durable results that survive a later restart.

### Phase 6 — Winning product gaps

Implement only the small additions that make the existing product easier to trust and judge:

1. **Sprite readiness panel** — runtime, service, storage, required connectors, and last automation.
2. **Run receipts** — provider contribution, Box file/version lineage, produced draft or opportunity, approval state, and errors. Redact secrets and raw links.
3. **Box onboarding and write-back** — visible scope warning, selected workspace, reconnection guidance, versioned upload, and retrieval.
4. **Dedicated demo workspace** — a labelled sample profile, Box evidence folder, and public sample opportunities that can be reset.
5. **Optional GitHub evidence** — only if it is connected and the import is useful; keep it out of the mandatory path.

After these changes, complete the automated checks and the live acceptance scenarios in the requirements. Do not spend the remaining implementation effort on unrelated features.

### Phase 7 — Verification and submission

1. Run the project's typecheck, tests, end-to-end checks, and production build. Keep test evidence separate from the live connector record.
2. Run the requirements acceptance scenarios on the Sprite: login, Box round-trip, Tavily run, provider-unavailable behavior, worker idempotency, restart, and sleep/wake.
3. Review browser and server logs for leaked secrets, raw file links, and private data. Remove anything unsafe.
4. Update the README with the demo link, architecture summary, local setup, Sprite deployment/migration steps, and the connector setup the owner must perform.
5. Update the three-minute video script to match verified behavior. Record the video with real Box and Tavily proof, the Sprite, the automation, and the approval boundary.
6. Submit the code link, demo, and short description. Provide demo credentials only via the submission field. Make the required social post and tag `@flydotio` before the deadline.
7. Recheck the current Hack-mas page for any updated daily challenge, Box brief, or submission instructions before final submission.

**Gate exit:** every required item in the event checklist is complete, the demo works from the Sprite, and the claims match the evidence.

## 4. Connector activation order

1. **Box** — connect in the dashboard after the Sprite exists; grant only the named Sprite. Verify list/download/create/upload/retrieve through the existing adapter.
2. **Tavily** — connect after Box. Verify search/extract/usage and budget enforcement.
3. **Gemini** — connect only if the grant includes the operation the app needs. Verify one generation, then keep manual fallback visible.
4. **GitHub** — connect only when the user wants repository evidence; verify a selected repository import.
5. **Resend and all other providers** — leave off unless their consent, sender, budget, and allowed operations are verified. They are never added to increase the connector count.

If the live connector's operation set or response shape differs from the existing adapter, treat that as an integration defect to fix or clearly disable. Never substitute a fabricated response.

## 5. Migration and rollback details

**Source of truth during rollout:** the SQLite database and generated files captured from the Fly volume at Gate 1. The Fly Machine is stopped for writes before the Sprite becomes active.

**State locations on the Sprite:** the configured `PROSPECT_RADAR_DATA_DIR` holds SQLite and generated files; temporary processing data is separate; the checkpoint holds a restorable filesystem image. The original documents remain in Box.

**Worker rule:** one active worker path at a time. The migration starts with the app's embedded worker or one explicit worker, not both. Job claiming remains inside the existing durable lease/fencing mechanism.

**Rollback trigger:** failed login, missing or mismatched critical records, repeated worker duplication, connector proof that cannot be made honest, or a failed restart check. On rollback, stop Sprite writes, restore the Sprite checkpoint if needed, and reactivate the untouched Fly baseline. Repair and retry from a new clean migration rather than joining two divergent databases.

**Cutover record:** keep the old URL, new URL, commit, backup checksum, row counts, environment variable names (not values), verification results, and retirement decision in the migration notes. Do not delete the old volume until the Sprite has passed the live checks.

## 6. Risks and controls

| Risk | Control |
|---|---|
| Organization cannot use Sprites until billing is enabled | Gate 0 is explicit and blocking; no fake local substitute is presented as a Sprite |
| Box grant can reach more files than the selected folder | Dedicated demo account/workspace, app-side folder allowlist, explicit warning, no arbitrary Box tool |
| Two deployments write the same data | Stop old writes before cutover; one worker path; rollback by restoring, not merging live writes |
| SQLite corruption during migration | Consistent backup, checksum, row counts, scratch restore, checkpoint before risky changes |
| Duplicate jobs or notifications | Durable leases, idempotent enqueueing, concurrent-trigger test |
| Long-lived Fly token on the Sprite | Operator creates automation via CLI; any in-app control-plane token is separately scoped and documented |
| Secrets or private Box links reach repo, video, or logs | Redaction review; dummy/dedicated accounts; no raw secrets in command history or docs |
| Connector exists but an operation is unavailable | Re-check discovery, fail closed, show setup state, fix the adapter only against verified behavior |
| Deadline pressure causes overstated claims | Every submission claim maps to a live-verified operation or a clearly labelled fixture; final page recheck before submission |

## 7. Definition of done

The migration is done when all of the following are true, with evidence recorded:

- [ ] The app and worker are running on the named Sprite and the Sprite service URL is the demo.
- [ ] SQLite and generated files are on the persistent filesystem and survive restart and sleep/wake.
- [ ] Box is connected and used live for evidence read, write-back, and later retrieval.
- [ ] Tavily is connected and used live for discovery from the Sprite.
- [ ] At least one Sprites automation has woken the Sprite and produced durable results.
- [ ] The app-level login protects the demo and unauthenticated access exposes no workspace data.
- [ ] Connector, runtime, storage, automation, and run status are truthful and easy to inspect.
- [ ] Automated checks pass and the live checks are recorded separately.
- [ ] The code, demo, short description, video, README, and required social post are ready.
- [ ] The Box narrative in the submission accurately describes the working evidence workflow.

## 8. Review request

This plan is for review, not authorization to change production yet.

- Approve the requirements and plan with **approve plan**; the next artifacts will be the detailed design and ordered tasks.
- Request changes by naming the section and the decision to change.
- The one external blocker to resolve before Sprite creation is the organization payment method in Gate 0.
