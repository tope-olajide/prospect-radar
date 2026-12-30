-- Slice 1 (staging only): identity, one private workspace per account and
-- revocable sessions. RLS policies and composite tenant foreign keys are
-- deliberately deferred to Slice 4; the tenant columns are already non-null.

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text,
  username text,
  password_hash text NOT NULL CHECK (length(password_hash) > 0),
  email_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_login_identifier_present
    CHECK (email IS NOT NULL OR username IS NOT NULL)
);

CREATE UNIQUE INDEX users_email_normalized_unique
  ON users (lower(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX users_username_normalized_unique
  ON users (lower(username)) WHERE username IS NOT NULL;

CREATE TABLE workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workspaces_name_length CHECK (length(btrim(name)) BETWEEN 2 AND 120)
);

CREATE TABLE workspace_memberships (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);

CREATE UNIQUE INDEX workspace_memberships_one_owner
  ON workspace_memberships (workspace_id) WHERE role = 'owner';
CREATE INDEX workspace_memberships_user
  ON workspace_memberships (user_id);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  token_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CONSTRAINT sessions_token_hash_length CHECK (length(token_hash) = 64),
  CONSTRAINT sessions_expiry_after_creation CHECK (expires_at > created_at)
);

CREATE UNIQUE INDEX sessions_token_hash_unique ON sessions (token_hash);
CREATE INDEX sessions_user ON sessions (user_id);
CREATE INDEX sessions_workspace ON sessions (workspace_id);
CREATE INDEX sessions_expires_at ON sessions (expires_at);

-- The key is a digest of the normalised identifier and source address, so raw
-- usernames and addresses need not be retained in the authentication store.
CREATE TABLE auth_throttle (
  throttle_key text PRIMARY KEY,
  failures integer NOT NULL CHECK (failures >= 0),
  reset_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
