-- Run as the migration/owner role after applying migrations 0001 through 0017.
-- Create the pr_migrator and pr_runtime roles and grant database CONNECT as the
-- Neon database owner before running this file. Never use this role for the
-- application or give its connection URL to the web app.
--
-- The runtime role gets only the DML the current stage application uses. There
-- are no blanket table grants, no default privileges and no sequence grants:
-- all current IDs are UUIDs. A future migration that adds an application table
-- must update this explicit list in the same reviewed change.

BEGIN;

REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM pr_runtime;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM pr_runtime;
REVOKE CREATE ON SCHEMA public FROM pr_runtime;
GRANT USAGE ON SCHEMA public TO pr_runtime;

-- Authentication, session, self-service registration and login-throttle paths.
GRANT SELECT, INSERT, UPDATE ON public.users TO pr_runtime;
GRANT SELECT, INSERT ON public.workspace_memberships TO pr_runtime;
GRANT SELECT, INSERT, UPDATE ON public.sessions TO pr_runtime;
GRANT SELECT, INSERT, UPDATE ON public.auth_tokens TO pr_runtime;
-- auth_throttle is the one intentionally mutable auth helper; expired
-- authentication state cleanup (sessions, auth_tokens, admin sessions and Box
-- OAuth states) belongs to the worker role only and is granted below.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.auth_throttle TO pr_runtime;

-- Workspace and profile paths, including the initial private workspace.
GRANT SELECT, INSERT, UPDATE ON public.workspaces TO pr_runtime;
GRANT SELECT, INSERT, UPDATE ON public.profiles TO pr_runtime;
GRANT SELECT, INSERT, UPDATE ON public.profile_facts TO pr_runtime;

-- Legacy alias resolution is a read-only dependency of imported fact
-- decisions. Only the migration role may create or change these mappings.
GRANT SELECT ON public.legacy_aliases TO pr_runtime;

-- Resumable onboarding and saved track preferences.
GRANT SELECT, INSERT, UPDATE ON public.onboarding_state TO pr_runtime;
GRANT SELECT, INSERT, UPDATE ON public.tracks TO pr_runtime;

-- Per-customer Box authorization and imported evidence. Provider tokens are
-- only accessible through the tenant-context runtime role, but remain encrypted.
GRANT SELECT, INSERT, UPDATE ON public.box_connections TO pr_runtime;
GRANT SELECT, INSERT, UPDATE ON public.box_oauth_states TO pr_runtime;
GRANT SELECT, INSERT, DELETE ON public.box_folders TO pr_runtime;
GRANT SELECT, INSERT, UPDATE ON public.evidence_files TO pr_runtime;
GRANT SELECT, INSERT, DELETE ON public.evidence_items TO pr_runtime;

-- Gemini consent is an auditable append-only user decision. Budgets are
-- operator-managed and read-only to the web role. Model results remain tenant
-- scoped, while the usage ledger is the platform cost source of truth.
GRANT SELECT, INSERT ON public.gemini_consents TO pr_runtime;
-- Budgets stay read-only to customers; approved admin quota changes write here
-- only inside a verified admin context. Row updates are audited separately.
GRANT SELECT, INSERT, UPDATE ON public.gemini_budgets TO pr_runtime;
GRANT SELECT, INSERT ON public.gemini_request_results TO pr_runtime;
GRANT SELECT ON public.provider_contribution_refs TO pr_runtime;
GRANT SELECT, INSERT, UPDATE ON public.usage_ledger TO pr_runtime;

-- Batch 2B imported records are shown in the staging review screens but are
-- not written by the web runtime. Keep these SELECT-only until a reviewed
-- change adds a runtime write path. The legacy outbox remains read-only;
-- Slice 9 uses the dedicated notification_* outbox instead.
GRANT SELECT ON public.fact_evidence,
  public.review_flags, public.business_signals, public.runs,
  public.run_jobs, public.run_steps, public.outbox,
  public.provider_contributions, public.packets, public.generated_documents,
  public.generated_document_facts, public.document_revisions, public.provider_policies,
  public.provider_cache, public.connector_readiness
  TO pr_runtime;

-- Tavily discovery writes: the worker may create/refresh opportunities,
-- link them to tracks and append source observations. Observations are
-- append-only and no discovery table is granted DELETE.
GRANT SELECT, INSERT, UPDATE ON public.opportunities, public.opportunity_tracks
  TO pr_runtime;
GRANT SELECT, INSERT ON public.source_observations TO pr_runtime;

-- Customer pursuit decisions. Stage history is append-only; opportunities are
-- not pipeline records and neither table is deletable by the runtime.
GRANT SELECT, INSERT, UPDATE ON public.pipeline_records TO pr_runtime;
GRANT SELECT, INSERT ON public.pipeline_stage_events TO pr_runtime;

-- Slice 9 durable jobs and global worker leases. Tenant RLS plus the fenced
-- lease token restrict every row operation; DELETE is intentionally absent.
GRANT SELECT, INSERT, UPDATE ON public.jobs TO pr_runtime;
GRANT SELECT, INSERT, UPDATE ON public.worker_leases TO pr_runtime;

-- Workspace scheduling stays disabled and without consent until explicitly
-- changed by the verified workspace owner.
GRANT SELECT, INSERT, UPDATE ON public.workspace_schedules TO pr_runtime;

-- Tenant-scoped notification settings, tokens, items and outbox. Payloads are
-- encrypted by the runtime before storage; no provider credentials live here.
GRANT SELECT, INSERT, UPDATE ON public.notification_settings TO pr_runtime;
GRANT SELECT, INSERT, UPDATE ON public.notification_tokens TO pr_runtime;
GRANT SELECT, INSERT, UPDATE ON public.notification_items TO pr_runtime;
GRANT SELECT, INSERT, UPDATE ON public.notification_outbox TO pr_runtime;
GRANT SELECT, INSERT ON public.notification_outbox_items TO pr_runtime;

-- Slice 10 platform administration. Identities can only be created and roles
-- assigned by an operator connection; the runtime can resolve/administer
-- sessions and append audit rows, and read/write operational controls. No
-- DELETE on audit/identity/session rows and no tenant-content grants change.
GRANT SELECT ON public.platform_admin_users TO pr_runtime;
GRANT SELECT, INSERT, UPDATE ON public.platform_admin_sessions TO pr_runtime;
GRANT SELECT, INSERT ON public.platform_admin_audit TO pr_runtime;
GRANT SELECT, INSERT, UPDATE ON public.workspace_admin_controls TO pr_runtime;
GRANT SELECT ON public.workspace_admin_metrics TO pr_runtime;
-- platform_admin_bootstrap is operator-only and intentionally not granted.

-- Slice 12 platform-admin MFA. TOTP secrets and recovery-code hashes are only
-- reachable inside the verified admin context; there is no DELETE grant.
GRANT SELECT, INSERT, UPDATE ON public.platform_admin_mfa TO pr_runtime;
GRANT SELECT, INSERT, UPDATE ON public.platform_admin_recovery_codes TO pr_runtime;

-- Slice 11 operations health. Only aggregate worker counters/timestamps;
-- no tenant content or credentials live here.
GRANT SELECT, INSERT, UPDATE ON public.operations_worker_heartbeats TO pr_runtime;

-- Explicitly verify the protected records stay inaccessible and the mapping is
-- read-only through the table privilege path. (PUBLIC must not have been given
-- table privileges either.)
DO $$
BEGIN
  IF has_table_privilege('pr_runtime', 'public.postgres_migrations', 'SELECT') THEN
    RAISE EXCEPTION 'pr_runtime must not read postgres_migrations';
  END IF;
  IF has_table_privilege('pr_runtime', 'public.legacy_aliases', 'INSERT')
     OR has_table_privilege('pr_runtime', 'public.legacy_aliases', 'UPDATE')
     OR has_table_privilege('pr_runtime', 'public.legacy_aliases', 'DELETE') THEN
    RAISE EXCEPTION 'pr_runtime must not modify legacy_aliases';
  END IF;
  IF NOT has_table_privilege('pr_runtime', 'public.legacy_aliases', 'SELECT') THEN
    RAISE EXCEPTION 'pr_runtime lost the read-only legacy_aliases mapping';
  END IF;
  IF has_schema_privilege('pr_runtime', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'pr_runtime must not create objects in public';
  END IF;
  IF NOT has_table_privilege('pr_runtime', 'public.profile_facts', 'UPDATE') THEN
    RAISE EXCEPTION 'pr_runtime lost a required profile_facts permission';
  END IF;
  IF NOT has_table_privilege('pr_runtime', 'public.auth_tokens', 'INSERT')
     OR NOT has_table_privilege('pr_runtime', 'public.auth_tokens', 'UPDATE')
     OR NOT has_table_privilege('pr_runtime', 'public.auth_tokens', 'SELECT') THEN
    RAISE EXCEPTION 'pr_runtime lost a required auth_tokens permission';
  END IF;
  IF NOT has_table_privilege('pr_runtime', 'public.users', 'INSERT') THEN
    RAISE EXCEPTION 'pr_runtime lost the self-service user INSERT permission';
  END IF;
  IF NOT has_table_privilege('pr_runtime', 'public.generated_documents', 'SELECT') THEN
    RAISE EXCEPTION 'pr_runtime lost read access to imported staging records';
  END IF;
  IF has_table_privilege('pr_runtime', 'public.jobs', 'DELETE')
     OR has_table_privilege('pr_runtime', 'public.notification_outbox', 'DELETE')
     OR has_table_privilege('pr_runtime', 'public.notification_tokens', 'DELETE') THEN
    RAISE EXCEPTION 'pr_runtime must not delete durable jobs or notification evidence';
  END IF;
  IF has_table_privilege('pr_runtime', 'public.outbox', 'INSERT')
     OR has_table_privilege('pr_runtime', 'public.outbox', 'UPDATE') THEN
    RAISE EXCEPTION 'legacy outbox must remain read-only';
  END IF;
  IF NOT has_table_privilege('pr_runtime', 'public.jobs', 'UPDATE')
     OR NOT has_table_privilege('pr_runtime', 'public.worker_leases', 'UPDATE')
     OR NOT has_table_privilege('pr_runtime', 'public.notification_outbox', 'UPDATE')
     OR NOT has_table_privilege('pr_runtime', 'public.workspace_schedules', 'INSERT') THEN
    RAISE EXCEPTION 'pr_runtime lost a required Slice 9 permission';
  END IF;
  IF has_table_privilege('pr_runtime', 'public.platform_admin_users', 'INSERT')
     OR has_table_privilege('pr_runtime', 'public.platform_admin_users', 'UPDATE')
     OR has_table_privilege('pr_runtime', 'public.platform_admin_users', 'DELETE')
     OR has_table_privilege('pr_runtime', 'public.platform_admin_bootstrap', 'SELECT')
     OR has_table_privilege('pr_runtime', 'public.platform_admin_bootstrap', 'INSERT')
     OR has_table_privilege('pr_runtime', 'public.platform_admin_audit', 'UPDATE')
     OR has_table_privilege('pr_runtime', 'public.platform_admin_audit', 'DELETE')
     OR has_table_privilege('pr_runtime', 'public.platform_admin_sessions', 'DELETE')
     OR has_table_privilege('pr_runtime', 'public.platform_admin_mfa', 'DELETE')
     OR has_table_privilege('pr_runtime', 'public.platform_admin_recovery_codes', 'DELETE') THEN
    RAISE EXCEPTION 'pr_runtime has a disallowed platform-admin permission';
  END IF;
  IF NOT has_table_privilege('pr_runtime', 'public.platform_admin_sessions', 'INSERT')
     OR NOT has_table_privilege('pr_runtime', 'public.platform_admin_audit', 'INSERT')
     OR NOT has_table_privilege('pr_runtime', 'public.workspace_admin_controls', 'UPDATE')
     OR NOT has_table_privilege('pr_runtime', 'public.workspace_admin_metrics', 'SELECT')
     OR NOT has_table_privilege('pr_runtime', 'public.gemini_budgets', 'UPDATE') THEN
    RAISE EXCEPTION 'pr_runtime lost a required Slice 10 permission';
  END IF;
  IF has_table_privilege('pr_runtime', 'public.opportunities', 'DELETE')
     OR has_table_privilege('pr_runtime', 'public.opportunity_tracks', 'DELETE')
     OR has_table_privilege('pr_runtime', 'public.source_observations', 'UPDATE')
     OR has_table_privilege('pr_runtime', 'public.source_observations', 'DELETE') THEN
    RAISE EXCEPTION 'pr_runtime has a disallowed discovery record permission';
  END IF;
  IF NOT has_table_privilege('pr_runtime', 'public.opportunities', 'INSERT')
     OR NOT has_table_privilege('pr_runtime', 'public.opportunities', 'UPDATE')
     OR NOT has_table_privilege('pr_runtime', 'public.opportunity_tracks', 'INSERT')
     OR NOT has_table_privilege('pr_runtime', 'public.opportunity_tracks', 'UPDATE')
     OR NOT has_table_privilege('pr_runtime', 'public.source_observations', 'INSERT') THEN
    RAISE EXCEPTION 'pr_runtime lost a required discovery write permission';
  END IF;
  IF NOT has_table_privilege('pr_runtime', 'public.pipeline_records', 'INSERT')
     OR NOT has_table_privilege('pr_runtime', 'public.pipeline_records', 'UPDATE')
     OR NOT has_table_privilege('pr_runtime', 'public.pipeline_stage_events', 'INSERT')
     OR has_table_privilege('pr_runtime', 'public.pipeline_stage_events', 'UPDATE')
     OR has_table_privilege('pr_runtime', 'public.pipeline_stage_events', 'DELETE')
     OR has_table_privilege('pr_runtime', 'public.pipeline_records', 'DELETE') THEN
    RAISE EXCEPTION 'pr_runtime has an invalid pipeline permission set';
  END IF;
  IF has_table_privilege('pr_runtime', 'public.sessions', 'DELETE')
     OR has_table_privilege('pr_runtime', 'public.auth_tokens', 'DELETE')
     OR has_table_privilege('pr_runtime', 'public.platform_admin_sessions', 'DELETE')
     OR has_table_privilege('pr_runtime', 'public.box_oauth_states', 'DELETE') THEN
    RAISE EXCEPTION 'pr_runtime must not delete authentication state; retention cleanup is worker-only';
  END IF;
  IF NOT has_table_privilege('pr_runtime', 'public.platform_admin_mfa', 'SELECT')
     OR NOT has_table_privilege('pr_runtime', 'public.platform_admin_mfa', 'INSERT')
     OR NOT has_table_privilege('pr_runtime', 'public.platform_admin_mfa', 'UPDATE')
     OR NOT has_table_privilege('pr_runtime', 'public.platform_admin_recovery_codes', 'SELECT')
     OR NOT has_table_privilege('pr_runtime', 'public.platform_admin_recovery_codes', 'INSERT')
     OR NOT has_table_privilege('pr_runtime', 'public.platform_admin_recovery_codes', 'UPDATE') THEN
    RAISE EXCEPTION 'pr_runtime lost a required Slice 12 permission';
  END IF;
END
$$;

-- Expired authentication-state retention cleanup (migration 0017). Only the
-- embedded worker role receives DELETE; migration 0017's row-level security
-- policies restrict it to rows already expired beyond the retention window
-- (30 days for sessions/tokens/admin sessions, 1 day for Box OAuth state).
-- The statement is conditional so this file still applies before pr_worker
-- exists; run the same grants again after creating pr_worker if needed.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pr_worker') THEN
    GRANT SELECT, DELETE ON public.sessions TO pr_worker;
    GRANT SELECT, DELETE ON public.auth_tokens TO pr_worker;
    GRANT SELECT, DELETE ON public.platform_admin_sessions TO pr_worker;
    GRANT SELECT, DELETE ON public.box_oauth_states TO pr_worker;
  END IF;
END
$$;

COMMIT;
