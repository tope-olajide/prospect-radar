-- Slice 7 (staging only): customer-specific Box authorization. All credentials
-- and provider identifiers are workspace-owned; no shared platform connection
-- can be used to read customer files.

CREATE TABLE box_connections (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES users(id),
  provider_subject text NOT NULL,
  provider_email text,
  encrypted_access_token text NOT NULL,
  encrypted_refresh_token text,
  token_key_id text NOT NULL,
  scopes_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL CHECK (
    status IN ('connected', 'reauth_required', 'revoked', 'legacy')
  ),
  expires_at timestamptz,
  connected_at timestamptz,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CONSTRAINT box_connections_workspace_id_key UNIQUE (workspace_id, id),
  CONSTRAINT box_connections_workspace_subject UNIQUE (workspace_id, provider_subject)
);
CREATE INDEX box_connections_workspace_status
  ON box_connections (workspace_id, status);

CREATE TABLE box_oauth_states (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id),
  state_hash text NOT NULL,
  encrypted_code_verifier text NOT NULL,
  token_key_id text NOT NULL,
  redirect_uri text NOT NULL,
  scopes_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL,
  CONSTRAINT box_oauth_states_state_hash_key UNIQUE (state_hash)
);
CREATE INDEX box_oauth_states_workspace_expiry
  ON box_oauth_states (workspace_id, expires_at);

CREATE TABLE box_folders (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL,
  provider_folder_id text NOT NULL,
  name text NOT NULL,
  parent_folder_id text,
  selected_at timestamptz NOT NULL,
  CONSTRAINT box_folders_connection_workspace
    FOREIGN KEY (workspace_id, connection_id)
    REFERENCES box_connections (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT box_folders_identity
    UNIQUE (workspace_id, connection_id, provider_folder_id)
);
CREATE INDEX box_folders_workspace_connection
  ON box_folders (workspace_id, connection_id);

-- Existing staging evidence rows pre-date per-customer authorization. Preserve
-- them with an explicitly non-usable placeholder connection; it has no token
-- and cannot be selected by the API. New imports always use a live connection.
ALTER TABLE evidence_files ADD COLUMN box_connection_id uuid;

INSERT INTO box_connections
  (id, workspace_id, owner_user_id, provider_subject, encrypted_access_token,
   encrypted_refresh_token, token_key_id, scopes_json, status, created_at, updated_at)
SELECT gen_random_uuid(), e.workspace_id, owner.user_id,
       'legacy:' || e.workspace_id::text, '', NULL, 'legacy', '[]'::jsonb,
       'legacy', now(), now()
  FROM (SELECT DISTINCT workspace_id FROM evidence_files) e
  JOIN LATERAL (
    SELECT user_id
      FROM workspace_memberships
     WHERE workspace_id = e.workspace_id
     ORDER BY (role = 'owner') DESC, created_at
     LIMIT 1
  ) owner ON true
ON CONFLICT (workspace_id, provider_subject) DO NOTHING;

UPDATE evidence_files e
   SET box_connection_id = c.id
  FROM box_connections c
 WHERE c.workspace_id = e.workspace_id
   AND c.provider_subject = 'legacy:' || e.workspace_id::text
   AND e.box_connection_id IS NULL;

ALTER TABLE evidence_files
  ALTER COLUMN box_connection_id SET NOT NULL,
  ADD CONSTRAINT evidence_files_connection_workspace
    FOREIGN KEY (workspace_id, box_connection_id)
    REFERENCES box_connections (workspace_id, id);
CREATE INDEX evidence_files_workspace_connection
  ON evidence_files (workspace_id, box_connection_id, status);

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'box_connections', 'box_oauth_states', 'box_folders'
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
