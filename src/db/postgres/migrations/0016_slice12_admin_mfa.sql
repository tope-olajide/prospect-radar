-- Slice 12 (production activation): platform-admin TOTP MFA and one-time
-- recovery codes. TOTP secrets are encrypted by the application before they
-- reach PostgreSQL. Rows are only accessible inside the verified admin context,
-- and the runtime role has no DELETE grant on either table.

CREATE TABLE platform_admin_mfa (
  admin_user_id uuid PRIMARY KEY REFERENCES platform_admin_users(id) ON DELETE RESTRICT,
  encrypted_secret text NOT NULL CHECK (length(encrypted_secret) > 0),
  confirmed_at timestamptz,
  last_used_step bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE platform_admin_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid NOT NULL REFERENCES platform_admin_users(id) ON DELETE RESTRICT,
  code_hash text NOT NULL UNIQUE CHECK (length(code_hash) = 64),
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz
);
CREATE INDEX platform_admin_recovery_codes_admin
  ON platform_admin_recovery_codes (admin_user_id, used_at);

-- Extend the append-only audit allowlist for MFA enrollment/reset events.
ALTER TABLE platform_admin_audit DROP CONSTRAINT platform_admin_audit_action_check;
ALTER TABLE platform_admin_audit ADD CONSTRAINT platform_admin_audit_action_check
  CHECK (action IN (
    'admin.signed_in', 'admin.signed_out', 'admin.bootstrap',
    'admin.role_assigned', 'admin.mfa_enrolled', 'admin.mfa_reset',
    'workspace.suspended', 'workspace.reactivated', 'workspace.quota_adjusted'
  ));

ALTER TABLE platform_admin_mfa ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_admin_mfa FORCE ROW LEVEL SECURITY;
ALTER TABLE platform_admin_recovery_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_admin_recovery_codes FORCE ROW LEVEL SECURITY;

-- Both tables are self-scoped to the single admin identity in context.
CREATE POLICY platform_admin_mfa_self_access ON platform_admin_mfa
  FOR ALL
  USING (admin_user_id = app_current_admin_user_id())
  WITH CHECK (admin_user_id = app_current_admin_user_id());

CREATE POLICY platform_admin_recovery_codes_self_access ON platform_admin_recovery_codes
  FOR ALL
  USING (admin_user_id = app_current_admin_user_id())
  WITH CHECK (admin_user_id = app_current_admin_user_id());
