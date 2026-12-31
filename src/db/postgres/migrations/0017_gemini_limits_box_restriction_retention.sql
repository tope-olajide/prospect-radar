-- Follow-up (staging/production): support the approved Gemini daily/monthly/
-- lifetime limits and add narrow retention cleanup policies for expired
-- authentication state.

-- One workspace can now hold all three approved budgets at once. The runtime
-- requires a daily, monthly and total row, all enabled, and clamps each row to
-- the approved hard ceiling.
ALTER TABLE gemini_budgets DROP CONSTRAINT IF EXISTS gemini_budgets_pkey;
ALTER TABLE gemini_budgets
  ADD CONSTRAINT gemini_budgets_pkey PRIMARY KEY (workspace_id, provider, period);

-- Narrow cleanup policies for the background worker's expired-auth-state
-- sweep. PostgreSQL only removes rows that are visible through SELECT
-- policies, so each table gets a narrow read policy plus a narrow DELETE
-- policy; both match only rows already expired beyond the retention window.
-- DELETE is granted only to the worker role (never pr_app), so the read
-- policy exposes nothing more than rows that are due for removal anyway.
CREATE POLICY sessions_expired_retention_read ON sessions
  FOR SELECT
  USING (expires_at < now() - interval '30 days');

CREATE POLICY auth_tokens_expired_retention_read ON auth_tokens
  FOR SELECT
  USING (expires_at < now() - interval '30 days');

CREATE POLICY platform_admin_sessions_expired_retention_read ON platform_admin_sessions
  FOR SELECT
  USING (expires_at < now() - interval '30 days');

CREATE POLICY box_oauth_states_expired_retention_read ON box_oauth_states
  FOR SELECT
  USING (
    expires_at < now() - interval '1 day'
    OR (consumed_at IS NOT NULL AND consumed_at < now() - interval '1 day')
  );

CREATE POLICY sessions_expired_retention_purge ON sessions
  FOR DELETE
  USING (expires_at < now() - interval '30 days');

CREATE POLICY auth_tokens_expired_retention_purge ON auth_tokens
  FOR DELETE
  USING (expires_at < now() - interval '30 days');

CREATE POLICY platform_admin_sessions_expired_retention_purge ON platform_admin_sessions
  FOR DELETE
  USING (expires_at < now() - interval '30 days');

CREATE POLICY box_oauth_states_expired_retention_purge ON box_oauth_states
  FOR DELETE
  USING (
    expires_at < now() - interval '1 day'
    OR (consumed_at IS NOT NULL AND consumed_at < now() - interval '1 day')
  );
