-- Slice 4 (staging only): database-enforced tenant isolation. The runtime
-- database role is not the table owner, has no BYPASSRLS and cannot switch to
-- the migration owner. Every customer-owned table is protected. Customer data
-- is visible only inside a transaction that carries the authenticated user and
-- workspace context, set by the server after session and membership checks.

CREATE OR REPLACE FUNCTION app_current_workspace_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT CASE
    WHEN current_setting('app.workspace_id', true) ~*
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN current_setting('app.workspace_id', true)::uuid
    ELSE NULL
  END
$$;

CREATE OR REPLACE FUNCTION app_current_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT CASE
    WHEN current_setting('app.user_id', true) ~*
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN current_setting('app.user_id', true)::uuid
    ELSE NULL
  END
$$;

CREATE OR REPLACE FUNCTION app_current_session_token_hash()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.session_token_hash', true), '')
$$;

CREATE OR REPLACE FUNCTION app_current_auth_token_hash()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.auth_token_hash', true), '')
$$;

CREATE OR REPLACE FUNCTION app_current_login_identifier()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.login_identifier', true), '')
$$;

-- Verify every table that previously relied only on application `workspace_id`
-- parameters has a composite tenant key. Child foreign keys introduced in
-- 0002 and 0003 can then never join an A child to a B parent.
DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'profiles', 'profile_facts', 'tracks',
    'evidence_files', 'evidence_items', 'fact_evidence', 'review_flags',
    'opportunities', 'source_observations', 'business_signals', 'jobs', 'runs',
    'outbox', 'worker_leases', 'provider_contributions', 'packets',
    'generated_documents', 'document_revisions', 'usage_ledger'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1
        FROM pg_constraint c
       WHERE c.conrelid = format('%I', table_name)::regclass
         AND c.contype = 'u'
         AND (
           SELECT array_agg(a.attname::text ORDER BY a.attname)
             FROM unnest(c.conkey) AS key(attnum)
             JOIN pg_attribute a
               ON a.attrelid = c.conrelid AND a.attnum = key.attnum
         ) = ARRAY['id', 'workspace_id']
    ) THEN
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT %I UNIQUE (workspace_id, id)',
        table_name,
        table_name || '_workspace_id_id_key'
      );
    END IF;
  END LOOP;
END
$$;

-- Customer-root tables.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspaces FORCE ROW LEVEL SECURITY;
ALTER TABLE workspace_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE auth_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_tokens FORCE ROW LEVEL SECURITY;

-- A user may only read/update their own identity. The second policy is the
-- deliberately narrow pre-login lookup for an exact email or username; it is
-- not a listing policy and it never applies without an explicit identifier.
CREATE POLICY users_self_access ON users
  FOR ALL
  USING (id = app_current_user_id())
  WITH CHECK (id = app_current_user_id());
CREATE POLICY users_login_lookup ON users
  FOR SELECT
  USING (
    app_current_login_identifier() IS NOT NULL
    AND (
      (email IS NOT NULL AND lower(email) = lower(app_current_login_identifier()))
      OR (username IS NOT NULL AND lower(username) = lower(app_current_login_identifier()))
    )
  );

CREATE POLICY workspaces_tenant_access ON workspaces
  FOR ALL
  USING (id = app_current_workspace_id() AND app_current_user_id() IS NOT NULL)
  WITH CHECK (id = app_current_workspace_id() AND app_current_user_id() IS NOT NULL);

-- Membership lookup before a workspace session exists is limited to the
-- authenticated user's own rows. Writes always require the workspace context.
CREATE POLICY workspace_memberships_self_read ON workspace_memberships
  FOR SELECT
  USING (
    user_id = app_current_user_id()
    AND (
      workspace_id = app_current_workspace_id()
      OR app_current_workspace_id() IS NULL
    )
  );
CREATE POLICY workspace_memberships_tenant_insert ON workspace_memberships
  FOR INSERT
  WITH CHECK (
    workspace_id = app_current_workspace_id()
    AND user_id = app_current_user_id()
  );
CREATE POLICY workspace_memberships_tenant_update ON workspace_memberships
  FOR UPDATE
  USING (
    workspace_id = app_current_workspace_id()
    AND user_id = app_current_user_id()
  )
  WITH CHECK (
    workspace_id = app_current_workspace_id()
    AND user_id = app_current_user_id()
  );
CREATE POLICY workspace_memberships_tenant_delete ON workspace_memberships
  FOR DELETE
  USING (
    workspace_id = app_current_workspace_id()
    AND user_id = app_current_user_id()
  );

-- The session resolver may read exactly the row for the presented secret
-- token. Every other session operation needs the workspace and user context.
-- Password recovery may revoke all of a user's own sessions without pinning a
-- particular workspace.
CREATE POLICY sessions_token_lookup ON sessions
  FOR SELECT
  USING (token_hash = app_current_session_token_hash());
CREATE POLICY sessions_self_read ON sessions
  FOR SELECT
  USING (
    user_id = app_current_user_id()
    AND (
      workspace_id = app_current_workspace_id()
      OR app_current_workspace_id() IS NULL
    )
  );
CREATE POLICY sessions_tenant_insert ON sessions
  FOR INSERT
  WITH CHECK (
    workspace_id = app_current_workspace_id()
    AND user_id = app_current_user_id()
  );
CREATE POLICY sessions_tenant_update ON sessions
  FOR UPDATE
  USING (
    workspace_id = app_current_workspace_id()
    AND user_id = app_current_user_id()
  )
  WITH CHECK (
    workspace_id = app_current_workspace_id()
    AND user_id = app_current_user_id()
  );
CREATE POLICY sessions_self_revoke ON sessions
  FOR UPDATE
  USING (
    user_id = app_current_user_id()
    AND app_current_workspace_id() IS NULL
  )
  WITH CHECK (user_id = app_current_user_id());
CREATE POLICY sessions_tenant_delete ON sessions
  FOR DELETE
  USING (
    workspace_id = app_current_workspace_id()
    AND user_id = app_current_user_id()
  );

-- Email verification and password recovery resolve a token by its secret hash
-- before any workspace is known. All token mutations remain user-scoped.
CREATE POLICY auth_tokens_self_access ON auth_tokens
  FOR ALL
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());
CREATE POLICY auth_tokens_hash_lookup ON auth_tokens
  FOR SELECT
  USING (token_hash = app_current_auth_token_hash());

-- Every workspace-owned table uses the same strict predicate. Missing or
-- malformed context makes the helper return NULL, which denies every row.
DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'legacy_aliases', 'profiles', 'profile_facts', 'onboarding_state', 'tracks',
    'evidence_files', 'evidence_items', 'fact_evidence', 'review_flags',
    'opportunities', 'opportunity_tracks', 'source_observations',
    'business_signals', 'jobs', 'runs', 'run_jobs', 'run_steps', 'outbox',
    'worker_leases', 'provider_contributions', 'packets', 'generated_documents',
    'generated_document_facts', 'document_revisions', 'provider_policies',
    'provider_cache', 'connector_readiness', 'usage_ledger'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (
         workspace_id = app_current_workspace_id()
         AND app_current_user_id() IS NOT NULL
       ) WITH CHECK (
         workspace_id = app_current_workspace_id()
         AND app_current_user_id() IS NOT NULL
       )',
      table_name || '_tenant_access',
      table_name
    );
  END LOOP;
END
$$;

COMMENT ON FUNCTION app_current_workspace_id() IS
  'Transaction-local tenant id; NULL when no verified context is present.';
COMMENT ON FUNCTION app_current_user_id() IS
  'Transaction-local authenticated user id; NULL when no verified context is present.';
COMMENT ON FUNCTION app_current_session_token_hash() IS
  'Narrow pre-session lookup context for one hashed session token.';
COMMENT ON FUNCTION app_current_auth_token_hash() IS
  'Narrow pre-session lookup context for one hashed email token.';
COMMENT ON FUNCTION app_current_login_identifier() IS
  'Narrow pre-login lookup context for an exact email or username.';
