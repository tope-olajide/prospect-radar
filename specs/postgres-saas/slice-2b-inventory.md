> **Historical record (PostgreSQL cutover planning).** The cutover and SQLite removal are complete. `POSTGRES_STAGING_ENABLED`, SQLite imports and the `/api/stage/*` API described in this record no longer exist. PostgreSQL is the only active database. These documents are not current runbooks. See [README](../../README.md) and [docs/sqlite-removal.md](../../docs/sqlite-removal.md).

# Slice 2B table inventory

This is the exact PostgreSQL inventory for batch 2B, authorized after the PM
accepted Slice 1 and batch 2A. Every table below is staged only and is not wired
to the production SQLite runtime. Verification and PM review evidence is in
[the 2B review record](slice-2b-acceptance.md).

## Included

| Domain | Legacy table | PostgreSQL table |
| --- | --- | --- |
| Evidence | `evidence_files` | `evidence_files` |
| Evidence | `evidence_items` | `evidence_items` |
| Evidence lineage | `fact_evidence` | `fact_evidence` |
| Evidence review | `review_flags` | `review_flags` |
| Opportunities | `opportunities` | `opportunities` |
| Opportunities | `opportunity_tracks` | `opportunity_tracks` |
| Discovery | `source_observations` | `source_observations` |
| Discovery | `business_signals` | `business_signals` |
| Discovery | `provider_contributions` | `provider_contributions` |
| Documents | `generated_documents` | `generated_documents` |
| Documents | `generated_document_facts` | `generated_document_facts` |
| Documents | `packets` | `packets` |
| Documents | `document_revisions` | `document_revisions` |
| Discovery | `provider_policies` | `provider_policies` |
| Discovery | `provider_cache` | `provider_cache` |
| Discovery | `connector_readiness` | `connector_readiness` |
| Usage | `usage_ledger` | `usage_ledger` |
| Jobs | `jobs` | `jobs` |
| Jobs | `runs` | `runs` |
| Jobs | `run_jobs` | `run_jobs` |
| Jobs | `run_steps` | `run_steps` |
| Outbox | `outbox` | `outbox` |
| Jobs | `worker_leases` | `worker_leases` |

Every table carries a non-null `workspace_id` and stores the complete source row
in `legacy_record_json`. Key relationships use tenant-scoped composite foreign
keys. Tables with their own legacy identifier use workspace-scoped aliases;
natural-key tables (`opportunity_tracks`, `generated_document_facts`,
`run_jobs`, `run_steps`, `provider_policies`, `provider_cache`,
`connector_readiness`) keep their natural composite key.

## Deliberately outside 2B

Later slices own `schedules`, `agent_activity`, `agent_controls`, `agent_plans`,
`agent_checkpoints`, `notification_*`, `verification_tokens`, `box_workspaces`,
`contacts`, `document_approvals`, `document_box_uploads`, `pipelines`,
`activities`, `followups`, `reminders`, `stage_confirmations` and `outcomes`.
They are not imported in batch 2B. The importer never enqueues, claims or
executes work on behalf of the running application; the PostgreSQL claim helper
is only exercised by tests. Scheduling, live provider calls and live delivery
remain disabled.
