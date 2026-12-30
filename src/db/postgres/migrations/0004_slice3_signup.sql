-- Slice 3 (staging only): hashed, single-use email ownership and password
-- recovery tokens. Public registration and live email delivery remain disabled
-- unless the explicit staging flags are set.

CREATE TABLE auth_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT auth_tokens_token_hash_length CHECK (length(token_hash) = 64),
  CONSTRAINT auth_tokens_expiry_after_creation CHECK (expires_at > created_at),
  CONSTRAINT auth_tokens_used_after_creation CHECK (used_at IS NULL OR used_at >= created_at),
  CONSTRAINT auth_tokens_revoked_after_creation CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);

CREATE UNIQUE INDEX auth_tokens_token_hash_unique ON auth_tokens (token_hash);
CREATE INDEX auth_tokens_user_purpose ON auth_tokens (user_id, purpose);
CREATE INDEX auth_tokens_expiry ON auth_tokens (expires_at);
