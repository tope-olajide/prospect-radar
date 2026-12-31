-- Run as the migration/owner role after applying migrations 0001 through 0013.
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
GRANT SELECT ON public.gemini_budgets TO pr_runtime;
GRANT SELECT, INSERT ON public.gemini_request_results TO pr_runtime;
GRANT SELECT ON public.provider_contribution_refs TO pr_runtime;
GRANT SELECT, INSERT, UPDATE ON public.usage_ledger TO pr_runtime;

-- Batch 2B imported records are shown in the staging review screens but are
-- not written by the web runtime. Keep these SELECT-only until a reviewed
-- change adds a runtime write path. The legacy outbox remains read-only;
-- Slice 9 uses the dedicated notification_* outbox instead.
GRANT SELECT ON public.fact_evidence,
  public.review_flags, public.opportunities, public.opportunity_tracks,
  public.source_observations, public.business_signals, public.runs,
  public.run_jobs, public.run_steps, public.outbox,
  public.provider_contributions, public.packets, public.generated_documents,
  public.generated_document_facts, public.document_revisions, public.provider_policies,
  public.provider_cache, public.connector_readiness
  TO pr_runtime;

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
END
$$;

COMMIT;
