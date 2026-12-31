-- Slice 10 (staging only): separately authenticated platform administration.
-- Admin identities, sessions and audit records are isolated from customer
-- identities and workspace memberships. Admin views use aggregate operational
-- projections only; no policy grants the admin context tenant-content access.

CREATE OR REPLACE FUNCTION app_current_admin_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT CASE
    WHEN current_setting('app.admin_user_id', true) ~*
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN current_setting('app.admin_user_id', true)::uuid
    ELSE NULL
  END
$$;

CREATE OR REPLACE FUNCTION app_current_admin_session_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT CASE
    WHEN current_setting('app.admin_session_id', true) ~*
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN current_setting('app.admin_session_id', true)::uuid
    ELSE NULL
  END
$$;

CREATE OR REPLACE FUNCTION app_current_admin_login_identifier()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.admin_login_identifier', true), '')
$$;

CREATE OR REPLACE FUNCTION app_current_admin_session_token_hash()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.admin_session_token_hash', true), '')
$$;

-- Platform identities are not workspace memberships and cannot be created by
-- the runtime role. Only an operator bootstrap/grant command using the owner
-- connection can create identities or change roles.
CREATE TABLE platform_admin_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  password_hash text NOT NULL CHECK (length(password_hash) > 0),
  role text NOT NULL CHECK (role IN ('platform_owner', 'platform_operator')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT platform_admin_users_email_present CHECK (length(btrim(email)) > 0),
  CONSTRAINT platform_admin_users_revoked_shape
    CHECK ((status = 'active' AND revoked_at IS NULL) OR (status = 'revoked' AND revoked_at IS NOT NULL))
);
CREATE UNIQUE INDEX platform_admin_users_email_unique
  ON platform_admin_users (lower(email));

-- A singleton protected bootstrap record captures the one operator-approved
-- first admin. It is immutable so a later API/database error cannot re-bootstrap.
CREATE TABLE platform_admin_bootstrap (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton = true),
  admin_user_id uuid NOT NULL REFERENCES platform_admin_users(id) ON DELETE RESTRICT,
  bootstrapped_by text NOT NULL CHECK (length(btrim(bootstrapped_by)) > 0),
  bootstrapped_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE platform_admin_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid NOT NULL REFERENCES platform_admin_users(id) ON DELETE RESTRICT,
  token_hash text NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CONSTRAINT platform_admin_sessions_expiry_after_creation CHECK (expires_at > created_at),
  CONSTRAINT platform_admin_sessions_revoked_after_creation CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);
CREATE INDEX platform_admin_sessions_admin
  ON platform_admin_sessions (admin_user_id, expires_at);
CREATE INDEX platform_admin_sessions_expiry
  ON platform_admin_sessions (expires_at);

-- Append-only operational audit. Rows contain identifiers and reasons only;
-- no tenant content, credentials, tokens or provider payloads belong here.
CREATE TABLE platform_admin_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_admin_user_id uuid NOT NULL REFERENCES platform_admin_users(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN (
    'admin.signed_in', 'admin.signed_out', 'admin.bootstrap',
    'admin.role_assigned', 'workspace.suspended', 'workspace.reactivated',
    'workspace.quota_adjusted'
  )),
  target_type text NOT NULL CHECK (target_type IN ('platform_admin', 'workspace')),
  target_id uuid NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 500),
  request_id text NOT NULL CHECK (length(btrim(request_id)) BETWEEN 8 AND 128),
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX platform_admin_audit_created
  ON platform_admin_audit (created_at DESC, id DESC);
CREATE INDEX platform_admin_audit_target
  ON platform_admin_audit (target_type, target_id, created_at DESC);

CREATE OR REPLACE FUNCTION platform_admin_audit_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'platform_admin_audit is append-only';
END;
$$;
CREATE TRIGGER platform_admin_audit_no_update_delete
  BEFORE UPDATE OR DELETE ON platform_admin_audit
  FOR EACH ROW EXECUTE FUNCTION platform_admin_audit_append_only();
CREATE TRIGGER platform_admin_audit_no_truncate
  BEFORE TRUNCATE ON platform_admin_audit
  FOR EACH STATEMENT EXECUTE FUNCTION platform_admin_audit_append_only();

CREATE OR REPLACE FUNCTION platform_admin_bootstrap_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'platform_admin_bootstrap is immutable';
END;
$$;
CREATE TRIGGER platform_admin_bootstrap_no_update_delete
  BEFORE UPDATE OR DELETE ON platform_admin_bootstrap
  FOR EACH ROW EXECUTE FUNCTION platform_admin_bootstrap_immutable();
CREATE TRIGGER platform_admin_bootstrap_no_truncate
  BEFORE TRUNCATE ON platform_admin_bootstrap
  FOR EACH STATEMENT EXECUTE FUNCTION platform_admin_bootstrap_immutable();

-- Operational controls contain status, approved limits and actor references
-- only. They are never a store for customer profile or evidence content.
CREATE TABLE workspace_admin_controls (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  status_reason text,
  status_changed_at timestamptz,
  status_changed_by uuid REFERENCES platform_admin_users(id) ON DELETE RESTRICT,
  gemini_period text CHECK (gemini_period IN ('daily', 'monthly', 'total')),
  gemini_limit_units bigint CHECK (gemini_limit_units >= 0),
  gemini_enabled boolean,
  quota_reason text,
  quota_changed_at timestamptz,
  quota_changed_by uuid REFERENCES platform_admin_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workspace_admin_controls_status_shape CHECK (
    status = 'active'
    OR (status_reason IS NOT NULL AND status_changed_at IS NOT NULL AND status_changed_by IS NOT NULL)
  ),
  CONSTRAINT workspace_admin_controls_quota_shape CHECK (
    (gemini_period IS NULL AND gemini_limit_units IS NULL AND gemini_enabled IS NULL
      AND quota_reason IS NULL AND quota_changed_at IS NULL)
    OR
    (gemini_period IS NOT NULL AND gemini_limit_units IS NOT NULL AND gemini_enabled IS NOT NULL
      AND quota_reason IS NOT NULL AND quota_changed_at IS NOT NULL)
  )
);

-- Aggregate operational projection. It holds no names beyond the workspace
-- display name and no profile, evidence, opportunity or message content.
CREATE TABLE workspace_admin_metrics (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  workspace_name text NOT NULL,
  workspace_created_at timestamptz NOT NULL,
  workspace_updated_at timestamptz NOT NULL,
  member_count integer NOT NULL DEFAULT 0 CHECK (member_count >= 0),
  profile_count integer NOT NULL DEFAULT 0 CHECK (profile_count >= 0),
  evidence_file_count integer NOT NULL DEFAULT 0 CHECK (evidence_file_count >= 0),
  evidence_item_count integer NOT NULL DEFAULT 0 CHECK (evidence_item_count >= 0),
  opportunity_count integer NOT NULL DEFAULT 0 CHECK (opportunity_count >= 0),
  job_count integer NOT NULL DEFAULT 0 CHECK (job_count >= 0),
  queued_job_count integer NOT NULL DEFAULT 0 CHECK (queued_job_count >= 0),
  notification_count integer NOT NULL DEFAULT 0 CHECK (notification_count >= 0),
  usage_units bigint NOT NULL DEFAULT 0 CHECK (usage_units >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- RLS for admin identity, session and audit tables. The runtime role can only
-- resolve one exact login/session token or act inside a verified admin context.
ALTER TABLE platform_admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_admin_users FORCE ROW LEVEL SECURITY;
ALTER TABLE platform_admin_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_admin_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE platform_admin_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_admin_audit FORCE ROW LEVEL SECURITY;
ALTER TABLE workspace_admin_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_admin_controls FORCE ROW LEVEL SECURITY;

CREATE POLICY platform_admin_users_login_lookup ON platform_admin_users
  FOR SELECT
  USING (
    app_current_admin_login_identifier() IS NOT NULL
    AND lower(email) = lower(app_current_admin_login_identifier())
  );
CREATE POLICY platform_admin_users_self_read ON platform_admin_users
  FOR SELECT
  USING (id = app_current_admin_user_id());
CREATE POLICY platform_admin_users_admin_read ON platform_admin_users
  FOR SELECT
  USING (app_current_admin_user_id() IS NOT NULL);
CREATE POLICY platform_admin_users_bootstrap_insert ON platform_admin_users
  FOR INSERT
  WITH CHECK (id = app_current_admin_user_id());
-- Role assignment runs through the operator/owner connection, which still
-- obeys forced RLS; only a platform_owner context may update identities.
CREATE POLICY platform_admin_users_owner_update ON platform_admin_users
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM platform_admin_users actor
       WHERE actor.id = app_current_admin_user_id()
         AND actor.role = 'platform_owner'
         AND actor.status = 'active'
    )
  )
  WITH CHECK (app_current_admin_user_id() IS NOT NULL);

CREATE POLICY platform_admin_sessions_token_lookup ON platform_admin_sessions
  FOR SELECT
  USING (token_hash = app_current_admin_session_token_hash());
CREATE POLICY platform_admin_sessions_self_read ON platform_admin_sessions
  FOR SELECT
  USING (admin_user_id = app_current_admin_user_id());
CREATE POLICY platform_admin_sessions_self_insert ON platform_admin_sessions
  FOR INSERT
  WITH CHECK (admin_user_id = app_current_admin_user_id());
CREATE POLICY platform_admin_sessions_self_update ON platform_admin_sessions
  FOR UPDATE
  USING (admin_user_id = app_current_admin_user_id())
  WITH CHECK (admin_user_id = app_current_admin_user_id());

CREATE POLICY platform_admin_audit_admin_read ON platform_admin_audit
  FOR SELECT
  USING (app_current_admin_user_id() IS NOT NULL);
CREATE POLICY platform_admin_audit_admin_insert ON platform_admin_audit
  FOR INSERT
  WITH CHECK (actor_admin_user_id = app_current_admin_user_id());

-- Tenant code may read only its own operational status. All writes require a
-- verified admin context; customer sessions cannot change controls.
CREATE POLICY workspace_admin_controls_tenant_read ON workspace_admin_controls
  FOR SELECT
  USING (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  );
CREATE POLICY workspace_admin_controls_admin_access ON workspace_admin_controls
  FOR ALL
  USING (app_current_admin_user_id() IS NOT NULL)
  WITH CHECK (app_current_admin_user_id() IS NOT NULL);

-- Narrow SECURITY DEFINER predicate usable from worker/global transactions
-- without exposing the controls table. Suspended workspaces are excluded from
-- new jobs and integrations.
CREATE OR REPLACE FUNCTION workspace_is_suspended(target uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM workspace_admin_controls
     WHERE workspace_id = target AND status = 'suspended'
  )
$$;

-- Aggregate projections are visible only to the admin boundary. Trigger
-- functions below run as their owner (SECURITY DEFINER) so tenant code never
-- needs direct write access and cannot read another workspace's counts.
ALTER TABLE workspace_admin_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_admin_metrics FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_admin_metrics_admin_read ON workspace_admin_metrics
  FOR SELECT
  USING (app_current_admin_user_id() IS NOT NULL);

-- Keep aggregate metrics synchronized without allowing tenant-context code to
-- read customer content tables outside membership/RLS.
CREATE OR REPLACE FUNCTION sync_workspace_admin_metrics_workspace()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO workspace_admin_metrics
      (workspace_id, workspace_name, workspace_created_at, workspace_updated_at)
    VALUES (NEW.id, NEW.name, NEW.created_at, NEW.updated_at)
    ON CONFLICT (workspace_id) DO UPDATE SET
      workspace_name = EXCLUDED.workspace_name,
      workspace_created_at = EXCLUDED.workspace_created_at,
      workspace_updated_at = EXCLUDED.workspace_updated_at,
      updated_at = now();
  ELSIF TG_OP = 'UPDATE' THEN
    UPDATE workspace_admin_metrics
       SET workspace_name = NEW.name,
           workspace_created_at = NEW.created_at,
           workspace_updated_at = NEW.updated_at,
           updated_at = now()
     WHERE workspace_id = NEW.id;
    IF NOT FOUND THEN
      INSERT INTO workspace_admin_metrics
        (workspace_id, workspace_name, workspace_created_at, workspace_updated_at)
      VALUES (NEW.id, NEW.name, NEW.created_at, NEW.updated_at);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER workspaces_admin_metrics_sync
  AFTER INSERT OR UPDATE ON workspaces
  FOR EACH ROW EXECUTE FUNCTION sync_workspace_admin_metrics_workspace();

CREATE OR REPLACE FUNCTION update_workspace_admin_metrics()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  metric text := TG_ARGV[0];
  target_workspace uuid;
  delta integer := 0;
BEGIN
  IF TG_OP = 'INSERT' THEN
    target_workspace := NEW.workspace_id;
    delta := 1;
  ELSIF TG_OP = 'DELETE' THEN
    target_workspace := OLD.workspace_id;
    delta := -1;
  ELSE
    RETURN NEW;
  END IF;

  UPDATE workspace_admin_metrics
     SET member_count = CASE WHEN metric = 'member_count'
           THEN GREATEST(0, member_count + delta) ELSE member_count END,
         profile_count = CASE WHEN metric = 'profile_count'
           THEN GREATEST(0, profile_count + delta) ELSE profile_count END,
         evidence_file_count = CASE WHEN metric = 'evidence_file_count'
           THEN GREATEST(0, evidence_file_count + delta) ELSE evidence_file_count END,
         evidence_item_count = CASE WHEN metric = 'evidence_item_count'
           THEN GREATEST(0, evidence_item_count + delta) ELSE evidence_item_count END,
         opportunity_count = CASE WHEN metric = 'opportunity_count'
           THEN GREATEST(0, opportunity_count + delta) ELSE opportunity_count END,
         job_count = CASE WHEN metric = 'job_count'
           THEN GREATEST(0, job_count + delta) ELSE job_count END,
         notification_count = CASE WHEN metric = 'notification_count'
           THEN GREATEST(0, notification_count + delta) ELSE notification_count END,
         updated_at = now()
   WHERE workspace_id = target_workspace;
  IF NOT FOUND THEN
    INSERT INTO workspace_admin_metrics
      (workspace_id, workspace_name, workspace_created_at, workspace_updated_at,
       member_count, profile_count, evidence_file_count, evidence_item_count,
       opportunity_count, job_count, notification_count)
    SELECT w.id, w.name, w.created_at, w.updated_at,
           CASE WHEN metric = 'member_count' THEN 1 ELSE 0 END,
           CASE WHEN metric = 'profile_count' THEN 1 ELSE 0 END,
           CASE WHEN metric = 'evidence_file_count' THEN 1 ELSE 0 END,
           CASE WHEN metric = 'evidence_item_count' THEN 1 ELSE 0 END,
           CASE WHEN metric = 'opportunity_count' THEN 1 ELSE 0 END,
           CASE WHEN metric = 'job_count' THEN 1 ELSE 0 END,
           CASE WHEN metric = 'notification_count' THEN 1 ELSE 0 END
      FROM workspaces w
     WHERE w.id = target_workspace
    ON CONFLICT (workspace_id) DO UPDATE SET
      member_count = GREATEST(0, workspace_admin_metrics.member_count
        + CASE WHEN metric = 'member_count' THEN 1 ELSE 0 END),
      profile_count = GREATEST(0, workspace_admin_metrics.profile_count
        + CASE WHEN metric = 'profile_count' THEN 1 ELSE 0 END),
      evidence_file_count = GREATEST(0, workspace_admin_metrics.evidence_file_count
        + CASE WHEN metric = 'evidence_file_count' THEN 1 ELSE 0 END),
      evidence_item_count = GREATEST(0, workspace_admin_metrics.evidence_item_count
        + CASE WHEN metric = 'evidence_item_count' THEN 1 ELSE 0 END),
      opportunity_count = GREATEST(0, workspace_admin_metrics.opportunity_count
        + CASE WHEN metric = 'opportunity_count' THEN 1 ELSE 0 END),
      job_count = GREATEST(0, workspace_admin_metrics.job_count
        + CASE WHEN metric = 'job_count' THEN 1 ELSE 0 END),
      notification_count = GREATEST(0, workspace_admin_metrics.notification_count
        + CASE WHEN metric = 'notification_count' THEN 1 ELSE 0 END),
      updated_at = now();
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER workspace_memberships_admin_metrics
  AFTER INSERT OR DELETE ON workspace_memberships
  FOR EACH ROW EXECUTE FUNCTION update_workspace_admin_metrics('member_count');
CREATE TRIGGER profiles_admin_metrics
  AFTER INSERT OR DELETE ON profiles
  FOR EACH ROW EXECUTE FUNCTION update_workspace_admin_metrics('profile_count');
CREATE TRIGGER evidence_files_admin_metrics
  AFTER INSERT OR DELETE ON evidence_files
  FOR EACH ROW EXECUTE FUNCTION update_workspace_admin_metrics('evidence_file_count');
CREATE TRIGGER evidence_items_admin_metrics
  AFTER INSERT OR DELETE ON evidence_items
  FOR EACH ROW EXECUTE FUNCTION update_workspace_admin_metrics('evidence_item_count');
CREATE TRIGGER opportunities_admin_metrics
  AFTER INSERT OR DELETE ON opportunities
  FOR EACH ROW EXECUTE FUNCTION update_workspace_admin_metrics('opportunity_count');
CREATE TRIGGER notification_outbox_admin_metrics
  AFTER INSERT OR DELETE ON notification_outbox
  FOR EACH ROW EXECUTE FUNCTION update_workspace_admin_metrics('notification_count');

CREATE OR REPLACE FUNCTION update_workspace_admin_job_metrics()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  target_workspace uuid;
  count_delta integer := 0;
  queued_delta integer := 0;
BEGIN
  IF TG_OP = 'INSERT' THEN
    target_workspace := NEW.workspace_id;
    count_delta := 1;
    queued_delta := CASE WHEN NEW.state = 'queued' THEN 1 ELSE 0 END;
  ELSIF TG_OP = 'DELETE' THEN
    target_workspace := OLD.workspace_id;
    count_delta := -1;
    queued_delta := CASE WHEN OLD.state = 'queued' THEN -1 ELSE 0 END;
  ELSE
    target_workspace := NEW.workspace_id;
    queued_delta :=
      CASE WHEN NEW.state = 'queued' THEN 1 ELSE 0 END
      - CASE WHEN OLD.state = 'queued' THEN 1 ELSE 0 END;
  END IF;

  UPDATE workspace_admin_metrics
     SET job_count = GREATEST(0, job_count + count_delta),
         queued_job_count = GREATEST(0, queued_job_count + queued_delta),
         updated_at = now()
   WHERE workspace_id = target_workspace;
  IF NOT FOUND THEN
    INSERT INTO workspace_admin_metrics
      (workspace_id, workspace_name, workspace_created_at, workspace_updated_at,
       job_count, queued_job_count)
    SELECT w.id, w.name, w.created_at, w.updated_at,
           GREATEST(0, count_delta), GREATEST(0, queued_delta)
      FROM workspaces w
     WHERE w.id = target_workspace
    ON CONFLICT (workspace_id) DO UPDATE SET
      job_count = GREATEST(0, workspace_admin_metrics.job_count + count_delta),
      queued_job_count = GREATEST(
        0, workspace_admin_metrics.queued_job_count + queued_delta
      ),
      updated_at = now();
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;
CREATE TRIGGER jobs_admin_metrics
  AFTER INSERT OR UPDATE OR DELETE ON jobs
  FOR EACH ROW EXECUTE FUNCTION update_workspace_admin_job_metrics();

CREATE OR REPLACE FUNCTION update_workspace_admin_usage_metrics()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  target_workspace uuid;
  unit_delta bigint := 0;
BEGIN
  IF TG_OP = 'INSERT' THEN
    target_workspace := NEW.workspace_id;
    unit_delta := NEW.units;
  ELSIF TG_OP = 'DELETE' THEN
    target_workspace := OLD.workspace_id;
    unit_delta := -OLD.units;
  ELSE
    IF NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN
      UPDATE workspace_admin_metrics
         SET usage_units = GREATEST(0, usage_units - OLD.units), updated_at = now()
       WHERE workspace_id = OLD.workspace_id;
    END IF;
    target_workspace := NEW.workspace_id;
    unit_delta := NEW.units - OLD.units;
  END IF;
  UPDATE workspace_admin_metrics
     SET usage_units = GREATEST(0, usage_units + unit_delta), updated_at = now()
   WHERE workspace_id = target_workspace;
  IF NOT FOUND THEN
    INSERT INTO workspace_admin_metrics
      (workspace_id, workspace_name, workspace_created_at, workspace_updated_at,
       usage_units)
    SELECT w.id, w.name, w.created_at, w.updated_at, GREATEST(0, unit_delta)
      FROM workspaces w
     WHERE w.id = target_workspace
    ON CONFLICT (workspace_id) DO UPDATE SET
      usage_units = GREATEST(0, workspace_admin_metrics.usage_units + unit_delta),
      updated_at = now();
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;
CREATE TRIGGER usage_ledger_admin_metrics
  AFTER INSERT OR UPDATE OR DELETE ON usage_ledger
  FOR EACH ROW EXECUTE FUNCTION update_workspace_admin_usage_metrics();

-- Database-level integration guard: while suspended, a workspace cannot
-- start OAuth, connect/select Box folders, record Gemini consent/results or
-- append usage. Existing rows stay readable and retained.
CREATE OR REPLACE FUNCTION enforce_workspace_integration_active()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF workspace_is_suspended(NEW.workspace_id) THEN
    RAISE EXCEPTION 'workspace is suspended' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER box_oauth_states_not_suspended
  BEFORE INSERT OR UPDATE ON box_oauth_states
  FOR EACH ROW EXECUTE FUNCTION enforce_workspace_integration_active();
CREATE TRIGGER box_connections_not_suspended
  BEFORE INSERT OR UPDATE ON box_connections
  FOR EACH ROW EXECUTE FUNCTION enforce_workspace_integration_active();
CREATE TRIGGER box_folders_not_suspended
  BEFORE INSERT OR UPDATE ON box_folders
  FOR EACH ROW EXECUTE FUNCTION enforce_workspace_integration_active();
CREATE TRIGGER gemini_consents_not_suspended
  BEFORE INSERT OR UPDATE ON gemini_consents
  FOR EACH ROW EXECUTE FUNCTION enforce_workspace_integration_active();
CREATE TRIGGER gemini_request_results_not_suspended
  BEFORE INSERT OR UPDATE ON gemini_request_results
  FOR EACH ROW EXECUTE FUNCTION enforce_workspace_integration_active();

-- Backfill aggregate projections for existing staging data.
INSERT INTO workspace_admin_metrics
  (workspace_id, workspace_name, workspace_created_at, workspace_updated_at)
SELECT w.id, w.name, w.created_at, w.updated_at
  FROM workspaces w
ON CONFLICT (workspace_id) DO UPDATE SET
  workspace_name = EXCLUDED.workspace_name,
  workspace_created_at = EXCLUDED.workspace_created_at,
  workspace_updated_at = EXCLUDED.workspace_updated_at;

UPDATE workspace_admin_metrics m
   SET member_count = COALESCE(c.member_count, 0),
       profile_count = COALESCE(c.profile_count, 0),
       evidence_file_count = COALESCE(c.evidence_file_count, 0),
       evidence_item_count = COALESCE(c.evidence_item_count, 0),
       opportunity_count = COALESCE(c.opportunity_count, 0),
       job_count = COALESCE(c.job_count, 0),
       queued_job_count = COALESCE(c.queued_job_count, 0),
       notification_count = COALESCE(c.notification_count, 0),
       usage_units = COALESCE(c.usage_units, 0)
  FROM (
    SELECT w.id AS workspace_id,
      (SELECT count(*)::int FROM workspace_memberships x WHERE x.workspace_id = w.id) AS member_count,
      (SELECT count(*)::int FROM profiles x WHERE x.workspace_id = w.id) AS profile_count,
      (SELECT count(*)::int FROM evidence_files x WHERE x.workspace_id = w.id) AS evidence_file_count,
      (SELECT count(*)::int FROM evidence_items x WHERE x.workspace_id = w.id) AS evidence_item_count,
      (SELECT count(*)::int FROM opportunities x WHERE x.workspace_id = w.id) AS opportunity_count,
      (SELECT count(*)::int FROM jobs x WHERE x.workspace_id = w.id) AS job_count,
      (SELECT count(*)::int FROM jobs x WHERE x.workspace_id = w.id AND x.state = 'queued') AS queued_job_count,
      (SELECT count(*)::int FROM notification_outbox x WHERE x.workspace_id = w.id) AS notification_count,
      (SELECT COALESCE(sum(x.units), 0)::bigint FROM usage_ledger x WHERE x.workspace_id = w.id) AS usage_units
    FROM workspaces w
  ) c
 WHERE m.workspace_id = c.workspace_id;

-- Backfill existing operator-approved Gemini budgets into the controls metadata.
INSERT INTO workspace_admin_controls
  (workspace_id, gemini_period, gemini_limit_units, gemini_enabled,
   quota_reason, quota_changed_at)
SELECT workspace_id, period, limit_units, enabled,
       'Imported existing approved budget', updated_at
  FROM gemini_budgets
ON CONFLICT (workspace_id) DO NOTHING;

-- Prevent adding any owner/member to a suspended workspace through any path.
CREATE OR REPLACE FUNCTION enforce_workspace_membership_active()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM workspace_admin_controls
     WHERE workspace_id = NEW.workspace_id AND status = 'suspended'
  ) THEN
    RAISE EXCEPTION 'workspace is suspended' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER workspace_memberships_not_suspended
  BEFORE INSERT ON workspace_memberships
  FOR EACH ROW EXECUTE FUNCTION enforce_workspace_membership_active();

-- Gemini budgets become writable only in admin context. Customer sessions keep
-- read-only access to their own row.
DROP POLICY gemini_budgets_tenant_access ON gemini_budgets;
CREATE POLICY gemini_budgets_tenant_read ON gemini_budgets
  FOR SELECT
  USING (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  );
CREATE POLICY gemini_budgets_admin_access ON gemini_budgets
  FOR ALL
  USING (app_current_admin_user_id() IS NOT NULL)
  WITH CHECK (app_current_admin_user_id() IS NOT NULL);

COMMENT ON TABLE platform_admin_users IS
  'Staging platform identities separate from customer workspace memberships.';
COMMENT ON TABLE platform_admin_audit IS
  'Append-only audited administrative operations; identifiers and reasons only.';
COMMENT ON TABLE workspace_admin_metrics IS
  'Aggregate non-content projection used by the isolated admin boundary.';
