-- Run as the migration/owner role after neon-runtime-role-grants.sql.
-- Result 1: required application privileges missing from pr_runtime (must be empty).
-- Result 2: extra privileges on the application tables (must be empty).
-- Result 3: migration reads, alias writes and schema creation must all be false;
--           the separate "missing" result already proves alias SELECT is present.

-- Required runtime privileges. Batch 2B imported records are read-only.
WITH expected(table_name, privilege_name) AS (
  VALUES
    ('users', 'SELECT'), ('users', 'INSERT'), ('users', 'UPDATE'),
    ('workspace_memberships', 'SELECT'), ('workspace_memberships', 'INSERT'),
    ('sessions', 'SELECT'), ('sessions', 'INSERT'), ('sessions', 'UPDATE'),
    ('auth_tokens', 'SELECT'), ('auth_tokens', 'INSERT'), ('auth_tokens', 'UPDATE'),
    ('auth_throttle', 'SELECT'), ('auth_throttle', 'INSERT'),
    ('auth_throttle', 'UPDATE'), ('auth_throttle', 'DELETE'),
    ('workspaces', 'SELECT'), ('workspaces', 'INSERT'), ('workspaces', 'UPDATE'),
    ('profiles', 'SELECT'), ('profiles', 'INSERT'), ('profiles', 'UPDATE'),
    ('profile_facts', 'SELECT'), ('profile_facts', 'INSERT'),
    ('profile_facts', 'UPDATE'),
    ('legacy_aliases', 'SELECT'),
    ('onboarding_state', 'SELECT'), ('onboarding_state', 'INSERT'),
    ('onboarding_state', 'UPDATE'),
    ('tracks', 'SELECT'), ('tracks', 'INSERT'), ('tracks', 'UPDATE'),
    ('box_connections', 'SELECT'), ('box_connections', 'INSERT'),
    ('box_connections', 'UPDATE'),
    ('box_oauth_states', 'SELECT'), ('box_oauth_states', 'INSERT'),
    ('box_oauth_states', 'UPDATE'),
    ('box_folders', 'SELECT'), ('box_folders', 'INSERT'), ('box_folders', 'DELETE'),
    ('evidence_files', 'SELECT'), ('evidence_files', 'INSERT'),
    ('evidence_files', 'UPDATE'),
    ('evidence_items', 'SELECT'), ('evidence_items', 'INSERT'),
    ('evidence_items', 'DELETE'), ('fact_evidence', 'SELECT'),
    ('review_flags', 'SELECT'),
    ('opportunities', 'SELECT'), ('opportunities', 'INSERT'),
    ('opportunities', 'UPDATE'),
    ('opportunity_tracks', 'SELECT'), ('opportunity_tracks', 'INSERT'),
    ('opportunity_tracks', 'UPDATE'),
    ('source_observations', 'SELECT'), ('source_observations', 'INSERT'),
    ('business_signals', 'SELECT'),
    ('runs', 'SELECT'), ('run_jobs', 'SELECT'), ('run_steps', 'SELECT'),
    ('outbox', 'SELECT'), ('provider_contributions', 'SELECT'),
    ('jobs', 'SELECT'), ('jobs', 'INSERT'), ('jobs', 'UPDATE'),
    ('worker_leases', 'SELECT'), ('worker_leases', 'INSERT'),
    ('worker_leases', 'UPDATE'),
    ('workspace_schedules', 'SELECT'), ('workspace_schedules', 'INSERT'),
    ('workspace_schedules', 'UPDATE'),
    ('notification_settings', 'SELECT'), ('notification_settings', 'INSERT'),
    ('notification_settings', 'UPDATE'),
    ('notification_tokens', 'SELECT'), ('notification_tokens', 'INSERT'),
    ('notification_tokens', 'UPDATE'),
    ('notification_items', 'SELECT'), ('notification_items', 'INSERT'),
    ('notification_items', 'UPDATE'),
    ('notification_outbox', 'SELECT'), ('notification_outbox', 'INSERT'),
    ('notification_outbox', 'UPDATE'),
    ('notification_outbox_items', 'SELECT'), ('notification_outbox_items', 'INSERT'),
    ('packets', 'SELECT'), ('generated_documents', 'SELECT'),
    ('generated_document_facts', 'SELECT'), ('document_revisions', 'SELECT'),
    ('provider_policies', 'SELECT'), ('provider_cache', 'SELECT'),
    ('connector_readiness', 'SELECT'),
    ('gemini_consents', 'SELECT'), ('gemini_consents', 'INSERT'),
    ('gemini_budgets', 'SELECT'), ('gemini_budgets', 'INSERT'),
    ('gemini_budgets', 'UPDATE'),
    ('gemini_request_results', 'SELECT'), ('gemini_request_results', 'INSERT'),
    ('provider_contribution_refs', 'SELECT'),
    ('usage_ledger', 'SELECT'), ('usage_ledger', 'INSERT'),
    ('usage_ledger', 'UPDATE'),
    ('platform_admin_users', 'SELECT'),
    ('platform_admin_sessions', 'SELECT'), ('platform_admin_sessions', 'INSERT'),
    ('platform_admin_sessions', 'UPDATE'),
    ('platform_admin_audit', 'SELECT'), ('platform_admin_audit', 'INSERT'),
    ('platform_admin_mfa', 'SELECT'), ('platform_admin_mfa', 'INSERT'),
    ('platform_admin_mfa', 'UPDATE'),
    ('platform_admin_recovery_codes', 'SELECT'),
    ('platform_admin_recovery_codes', 'INSERT'),
    ('platform_admin_recovery_codes', 'UPDATE'),
    ('workspace_admin_controls', 'SELECT'), ('workspace_admin_controls', 'INSERT'),
    ('workspace_admin_controls', 'UPDATE'),
    ('workspace_admin_metrics', 'SELECT'),
    ('operations_worker_heartbeats', 'SELECT'),
    ('operations_worker_heartbeats', 'INSERT'),
    ('operations_worker_heartbeats', 'UPDATE')
),
actual AS (
  SELECT t.table_name, p.privilege_name
    FROM (VALUES
      ('users'), ('workspace_memberships'), ('sessions'), ('auth_tokens'),
      ('auth_throttle'), ('workspaces'), ('profiles'), ('profile_facts'),
      ('legacy_aliases'), ('onboarding_state'), ('tracks'),
      ('box_connections'), ('box_oauth_states'), ('box_folders'),
      ('evidence_files'), ('evidence_items'), ('fact_evidence'), ('review_flags'),
      ('opportunities'), ('opportunity_tracks'), ('source_observations'),
      ('business_signals'), ('jobs'), ('runs'), ('run_jobs'), ('run_steps'),
      ('outbox'), ('worker_leases'), ('provider_contributions'), ('packets'),
      ('generated_documents'), ('generated_document_facts'), ('document_revisions'),
      ('provider_policies'), ('provider_cache'), ('connector_readiness'),
      ('usage_ledger'), ('gemini_consents'), ('gemini_budgets'),
      ('gemini_request_results'), ('provider_contribution_refs'),
      ('workspace_schedules'), ('notification_settings'),
      ('notification_tokens'), ('notification_items'),
      ('notification_outbox'), ('notification_outbox_items'),
      ('platform_admin_users'), ('platform_admin_sessions'),
      ('platform_admin_audit'), ('platform_admin_mfa'),
      ('platform_admin_recovery_codes'), ('workspace_admin_controls'),
      ('workspace_admin_metrics'), ('operations_worker_heartbeats')
    ) AS t(table_name)
    CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'))
      AS p(privilege_name)
   WHERE has_table_privilege(
     'pr_runtime', format('public.%I', t.table_name), p.privilege_name
   )
)
SELECT e.table_name, e.privilege_name
  FROM expected e
  LEFT JOIN actual a USING (table_name, privilege_name)
 WHERE a.table_name IS NULL
 ORDER BY e.table_name, e.privilege_name;

WITH expected(table_name, privilege_name) AS (
  VALUES
    ('users', 'SELECT'), ('users', 'INSERT'), ('users', 'UPDATE'),
    ('workspace_memberships', 'SELECT'), ('workspace_memberships', 'INSERT'),
    ('sessions', 'SELECT'), ('sessions', 'INSERT'), ('sessions', 'UPDATE'),
    ('auth_tokens', 'SELECT'), ('auth_tokens', 'INSERT'), ('auth_tokens', 'UPDATE'),
    ('auth_throttle', 'SELECT'), ('auth_throttle', 'INSERT'),
    ('auth_throttle', 'UPDATE'), ('auth_throttle', 'DELETE'),
    ('workspaces', 'SELECT'), ('workspaces', 'INSERT'), ('workspaces', 'UPDATE'),
    ('profiles', 'SELECT'), ('profiles', 'INSERT'), ('profiles', 'UPDATE'),
    ('profile_facts', 'SELECT'), ('profile_facts', 'INSERT'),
    ('profile_facts', 'UPDATE'),
    ('legacy_aliases', 'SELECT'),
    ('onboarding_state', 'SELECT'), ('onboarding_state', 'INSERT'),
    ('onboarding_state', 'UPDATE'),
    ('tracks', 'SELECT'), ('tracks', 'INSERT'), ('tracks', 'UPDATE'),
    ('box_connections', 'SELECT'), ('box_connections', 'INSERT'),
    ('box_connections', 'UPDATE'),
    ('box_oauth_states', 'SELECT'), ('box_oauth_states', 'INSERT'),
    ('box_oauth_states', 'UPDATE'),
    ('box_folders', 'SELECT'), ('box_folders', 'INSERT'), ('box_folders', 'DELETE'),
    ('evidence_files', 'SELECT'), ('evidence_files', 'INSERT'),
    ('evidence_files', 'UPDATE'),
    ('evidence_items', 'SELECT'), ('evidence_items', 'INSERT'),
    ('evidence_items', 'DELETE'), ('fact_evidence', 'SELECT'),
    ('review_flags', 'SELECT'),
    ('opportunities', 'SELECT'), ('opportunities', 'INSERT'),
    ('opportunities', 'UPDATE'),
    ('opportunity_tracks', 'SELECT'), ('opportunity_tracks', 'INSERT'),
    ('opportunity_tracks', 'UPDATE'),
    ('source_observations', 'SELECT'), ('source_observations', 'INSERT'),
    ('business_signals', 'SELECT'),
    ('runs', 'SELECT'), ('run_jobs', 'SELECT'), ('run_steps', 'SELECT'),
    ('outbox', 'SELECT'), ('provider_contributions', 'SELECT'),
    ('jobs', 'SELECT'), ('jobs', 'INSERT'), ('jobs', 'UPDATE'),
    ('worker_leases', 'SELECT'), ('worker_leases', 'INSERT'),
    ('worker_leases', 'UPDATE'),
    ('workspace_schedules', 'SELECT'), ('workspace_schedules', 'INSERT'),
    ('workspace_schedules', 'UPDATE'),
    ('notification_settings', 'SELECT'), ('notification_settings', 'INSERT'),
    ('notification_settings', 'UPDATE'),
    ('notification_tokens', 'SELECT'), ('notification_tokens', 'INSERT'),
    ('notification_tokens', 'UPDATE'),
    ('notification_items', 'SELECT'), ('notification_items', 'INSERT'),
    ('notification_items', 'UPDATE'),
    ('notification_outbox', 'SELECT'), ('notification_outbox', 'INSERT'),
    ('notification_outbox', 'UPDATE'),
    ('notification_outbox_items', 'SELECT'), ('notification_outbox_items', 'INSERT'),
    ('packets', 'SELECT'), ('generated_documents', 'SELECT'),
    ('generated_document_facts', 'SELECT'), ('document_revisions', 'SELECT'),
    ('provider_policies', 'SELECT'), ('provider_cache', 'SELECT'),
    ('connector_readiness', 'SELECT'),
    ('gemini_consents', 'SELECT'), ('gemini_consents', 'INSERT'),
    ('gemini_budgets', 'SELECT'), ('gemini_budgets', 'INSERT'),
    ('gemini_budgets', 'UPDATE'),
    ('gemini_request_results', 'SELECT'), ('gemini_request_results', 'INSERT'),
    ('provider_contribution_refs', 'SELECT'),
    ('usage_ledger', 'SELECT'), ('usage_ledger', 'INSERT'),
    ('usage_ledger', 'UPDATE'),
    ('platform_admin_users', 'SELECT'),
    ('platform_admin_sessions', 'SELECT'), ('platform_admin_sessions', 'INSERT'),
    ('platform_admin_sessions', 'UPDATE'),
    ('platform_admin_audit', 'SELECT'), ('platform_admin_audit', 'INSERT'),
    ('platform_admin_mfa', 'SELECT'), ('platform_admin_mfa', 'INSERT'),
    ('platform_admin_mfa', 'UPDATE'),
    ('platform_admin_recovery_codes', 'SELECT'),
    ('platform_admin_recovery_codes', 'INSERT'),
    ('platform_admin_recovery_codes', 'UPDATE'),
    ('workspace_admin_controls', 'SELECT'), ('workspace_admin_controls', 'INSERT'),
    ('workspace_admin_controls', 'UPDATE'),
    ('workspace_admin_metrics', 'SELECT'),
    ('operations_worker_heartbeats', 'SELECT'),
    ('operations_worker_heartbeats', 'INSERT'),
    ('operations_worker_heartbeats', 'UPDATE')
),
actual AS (
  SELECT t.table_name, p.privilege_name
    FROM (VALUES
      ('users'), ('workspace_memberships'), ('sessions'), ('auth_tokens'),
      ('auth_throttle'), ('workspaces'), ('profiles'), ('profile_facts'),
      ('legacy_aliases'), ('onboarding_state'), ('tracks'),
      ('box_connections'), ('box_oauth_states'), ('box_folders'),
      ('evidence_files'), ('evidence_items'), ('fact_evidence'), ('review_flags'),
      ('opportunities'), ('opportunity_tracks'), ('source_observations'),
      ('business_signals'), ('jobs'), ('runs'), ('run_jobs'), ('run_steps'),
      ('outbox'), ('worker_leases'), ('provider_contributions'), ('packets'),
      ('generated_documents'), ('generated_document_facts'), ('document_revisions'),
      ('provider_policies'), ('provider_cache'), ('connector_readiness'),
      ('usage_ledger'), ('gemini_consents'), ('gemini_budgets'),
      ('gemini_request_results'), ('provider_contribution_refs'),
      ('workspace_schedules'), ('notification_settings'),
      ('notification_tokens'), ('notification_items'),
      ('notification_outbox'), ('notification_outbox_items'),
      ('platform_admin_users'), ('platform_admin_sessions'),
      ('platform_admin_audit'), ('platform_admin_mfa'),
      ('platform_admin_recovery_codes'), ('workspace_admin_controls'),
      ('workspace_admin_metrics'), ('operations_worker_heartbeats')
    ) AS t(table_name)
    CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'))
      AS p(privilege_name)
   WHERE has_table_privilege(
     'pr_runtime', format('public.%I', t.table_name), p.privilege_name
   )
)
SELECT a.table_name, a.privilege_name
  FROM actual a
  LEFT JOIN expected e USING (table_name, privilege_name)
 WHERE e.table_name IS NULL
 ORDER BY a.table_name, a.privilege_name;

SELECT
  has_table_privilege('pr_runtime', 'public.postgres_migrations', 'SELECT')
    AS can_read_migrations,
  has_table_privilege('pr_runtime', 'public.legacy_aliases', 'INSERT')
    AS can_insert_legacy_aliases,
  has_table_privilege('pr_runtime', 'public.legacy_aliases', 'UPDATE')
    AS can_update_legacy_aliases,
  has_table_privilege('pr_runtime', 'public.legacy_aliases', 'DELETE')
    AS can_delete_legacy_aliases,
  has_schema_privilege('pr_runtime', 'public', 'CREATE')
    AS can_create_in_public;

