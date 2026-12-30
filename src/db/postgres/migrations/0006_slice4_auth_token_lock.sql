-- Slice 4 follow-up: verifying an email or resetting a password locks the
-- token row before the user is known. PostgreSQL applies UPDATE policies to
-- SELECT ... FOR UPDATE, so the hash-only SELECT policy is not enough. This
-- policy is limited to the presented token hash and still requires the
-- resolved user for the WITH CHECK side of any update.

CREATE POLICY auth_tokens_hash_lock ON auth_tokens
  FOR UPDATE
  USING (token_hash = app_current_auth_token_hash())
  WITH CHECK (user_id = app_current_user_id());
