-- Slice 4 follow-up: password reset and verification resend lock the matching
-- account before issuing a token. Like the auth-token lookup in 0006, this
-- SELECT ... FOR UPDATE needs a narrow UPDATE policy. It remains limited to the
-- explicitly supplied login identifier and cannot update without the resolved
-- user context.

CREATE POLICY users_login_identifier_lock ON users
  FOR UPDATE
  USING (
    app_current_login_identifier() IS NOT NULL
    AND (
      (email IS NOT NULL AND lower(email) = lower(app_current_login_identifier()))
      OR (username IS NOT NULL AND lower(username) = lower(app_current_login_identifier()))
    )
  )
  WITH CHECK (id = app_current_user_id());
