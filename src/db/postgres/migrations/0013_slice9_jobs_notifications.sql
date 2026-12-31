-- Slice 9 (staging only): tenant-aware scheduling, durable jobs and
-- notification delivery. Schedules are created disabled with no consent and
-- no rows are seeded. Notification recipients and payloads remain encrypted;
-- provider credentials are never stored in these tables.

CREATE OR REPLACE FUNCTION app_current_worker_id()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.worker_id', true), '')
$$;

CREATE OR REPLACE FUNCTION app_current_notification_token_hash()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.notification_token_hash', true), '')
$$;

-- Durable job lifecycle. Existing imported jobs keep a NULL owner and are
-- rejected by the worker until a verified owner is present; every new job is
-- bound to a workspace membership.
ALTER TABLE jobs
  ADD COLUMN owner_user_id uuid,
  ADD COLUMN max_attempts integer NOT NULL DEFAULT 5,
  ADD COLUMN result_json jsonb,
  ADD COLUMN last_error_code text,
  ADD COLUMN started_at timestamptz,
  ADD COLUMN finished_at timestamptz,
  ADD COLUMN canceled_at timestamptz,
  ADD CONSTRAINT jobs_max_attempts_bounded
    CHECK (max_attempts >= 1 AND max_attempts <= 20),
  ADD CONSTRAINT jobs_owner_membership
    FOREIGN KEY (workspace_id, owner_user_id)
    REFERENCES workspace_memberships (workspace_id, user_id) ON DELETE RESTRICT;

CREATE INDEX jobs_global_claim
  ON jobs (state, available_at, created_at)
  WHERE state IN ('queued', 'running');

-- Global worker claim access is separate from tenant access and only applies
-- when the server has bound app.worker_id for a worker transaction. Tenant
-- user transactions never set that value and remain strictly workspace-bound.
CREATE POLICY jobs_worker_claim_select ON jobs
  FOR SELECT
  USING (app_current_worker_id() IS NOT NULL);
CREATE POLICY jobs_worker_claim_update ON jobs
  FOR UPDATE
  USING (app_current_worker_id() IS NOT NULL)
  WITH CHECK (app_current_worker_id() IS NOT NULL);

CREATE POLICY worker_leases_worker_access ON worker_leases
  FOR ALL
  USING (app_current_worker_id() IS NOT NULL)
  WITH CHECK (app_current_worker_id() IS NOT NULL);

CREATE TABLE workspace_schedules (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('discovery.scheduled')),
  enabled boolean NOT NULL DEFAULT false,
  consent boolean NOT NULL DEFAULT false,
  consent_user_id uuid,
  consent_at timestamptz,
  interval_seconds integer NOT NULL DEFAULT 3600
    CHECK (interval_seconds >= 300 AND interval_seconds <= 604800),
  next_run_at timestamptz,
  last_run_at timestamptz,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, kind),
  CONSTRAINT workspace_schedules_consent_shape CHECK (
    (consent = false AND consent_user_id IS NULL AND consent_at IS NULL)
    OR (consent = true AND consent_user_id IS NOT NULL AND consent_at IS NOT NULL)
  ),
  CONSTRAINT workspace_schedules_enabled_requires_consent
    CHECK (enabled = false OR consent = true),
  CONSTRAINT workspace_schedules_consent_membership
    FOREIGN KEY (workspace_id, consent_user_id)
    REFERENCES workspace_memberships (workspace_id, user_id) ON DELETE RESTRICT
);
CREATE INDEX workspace_schedules_due
  ON workspace_schedules (enabled, next_run_at)
  WHERE enabled = true;

CREATE TABLE notification_settings (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  address_encrypted text,
  address_hash text,
  address_status text NOT NULL DEFAULT 'unset'
    CHECK (address_status IN ('unset', 'pending', 'verified')),
  verified_at timestamptz,
  consent boolean NOT NULL DEFAULT false,
  consent_at timestamptz,
  track_ids_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  min_fit integer NOT NULL DEFAULT 60 CHECK (min_fit >= 0 AND min_fit <= 100),
  exclusions_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  cadence text NOT NULL DEFAULT 'immediate'
    CHECK (cadence IN ('immediate', 'daily', 'weekly')),
  timezone text NOT NULL DEFAULT 'UTC',
  suppressed boolean NOT NULL DEFAULT false,
  suppression_reason text,
  last_digest_at timestamptz,
  next_digest_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notification_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  address_hash text NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('verification', 'unsubscribe')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notification_tokens_workspace_address
  ON notification_tokens (workspace_id, address_hash, purpose, created_at DESC);

CREATE TABLE notification_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL,
  generation_key text NOT NULL DEFAULT 'opportunity',
  track_ids_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  title text NOT NULL,
  match_reasons_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  score numeric,
  status text NOT NULL DEFAULT 'queued',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_items_opportunity_workspace
    FOREIGN KEY (workspace_id, opportunity_id)
    REFERENCES opportunities (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT notification_items_generation_unique
    UNIQUE (workspace_id, opportunity_id, generation_key),
  CONSTRAINT notification_items_workspace_id_unique
    UNIQUE (workspace_id, id)
);
CREATE INDEX notification_items_workspace_status
  ON notification_items (workspace_id, status, created_at);

CREATE TABLE notification_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verification', 'alert', 'digest', 'test')),
  recipient_ref text NOT NULL,
  recipient_hash text,
  payload_encrypted text NOT NULL DEFAULT '',
  payload_hash text NOT NULL DEFAULT '',
  idempotency_key text NOT NULL,
  status text NOT NULL CHECK (
    status IN ('scheduled', 'queued', 'sending', 'accepted', 'delivered',
               'failed', 'suppressed', 'unknown', 'canceled')
  ),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_attempt_at timestamptz,
  window_expires_at timestamptz,
  last_error_code text,
  last_error text,
  provider_message_id text,
  accepted_at timestamptz,
  delivered_at timestamptz,
  last_event_at timestamptz,
  delivery_mode text CHECK (delivery_mode IN ('mocked', 'live')),
  consent_snapshot text NOT NULL DEFAULT 'not_checked',
  suppression_snapshot text NOT NULL DEFAULT 'not_checked',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_outbox_workspace_idempotency
    UNIQUE (workspace_id, idempotency_key),
  CONSTRAINT notification_outbox_workspace_id_unique
    UNIQUE (workspace_id, id)
);
CREATE INDEX notification_outbox_workspace_status
  ON notification_outbox (workspace_id, status, created_at);
CREATE INDEX notification_outbox_provider_message
  ON notification_outbox (provider_message_id);

CREATE TABLE notification_outbox_items (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  outbox_id uuid NOT NULL,
  item_id uuid NOT NULL,
  PRIMARY KEY (workspace_id, outbox_id, item_id),
  CONSTRAINT notification_outbox_items_outbox_workspace
    FOREIGN KEY (workspace_id, outbox_id)
    REFERENCES notification_outbox (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT notification_outbox_items_item_workspace
    FOREIGN KEY (workspace_id, item_id)
    REFERENCES notification_items (workspace_id, id) ON DELETE CASCADE
);

-- Enable and force tenant RLS on every Slice 9 table.
ALTER TABLE workspace_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_schedules FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_schedules_tenant_access ON workspace_schedules
  FOR ALL
  USING (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  )
  WITH CHECK (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  );

ALTER TABLE notification_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_settings_tenant_access ON notification_settings
  FOR ALL
  USING (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  )
  WITH CHECK (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  );
-- A token-bearing endpoint can read/update only the workspace settings that
-- owns the exact presented token hash; no workspace listing is possible.
CREATE POLICY notification_settings_token_read ON notification_settings
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM notification_tokens t
       WHERE t.workspace_id = notification_settings.workspace_id
         AND t.token_hash = app_current_notification_token_hash()
         AND t.revoked_at IS NULL
    )
  );
CREATE POLICY notification_settings_token_update ON notification_settings
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM notification_tokens t
       WHERE t.workspace_id = notification_settings.workspace_id
         AND t.token_hash = app_current_notification_token_hash()
         AND t.revoked_at IS NULL
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM notification_tokens t
       WHERE t.workspace_id = notification_settings.workspace_id
         AND t.token_hash = app_current_notification_token_hash()
         AND t.revoked_at IS NULL
    )
  );

ALTER TABLE notification_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_tokens FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_tokens_tenant_access ON notification_tokens
  FOR ALL
  USING (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  )
  WITH CHECK (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  );
CREATE POLICY notification_tokens_hash_lookup ON notification_tokens
  FOR SELECT
  USING (token_hash = app_current_notification_token_hash());
CREATE POLICY notification_tokens_hash_consume ON notification_tokens
  FOR UPDATE
  USING (token_hash = app_current_notification_token_hash())
  WITH CHECK (token_hash = app_current_notification_token_hash());

ALTER TABLE notification_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_items FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_items_tenant_access ON notification_items
  FOR ALL
  USING (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  )
  WITH CHECK (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  );

ALTER TABLE notification_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_outbox_tenant_access ON notification_outbox
  FOR ALL
  USING (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  )
  WITH CHECK (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  );
CREATE POLICY notification_outbox_token_access ON notification_outbox
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM notification_tokens t
       WHERE t.workspace_id = notification_outbox.workspace_id
         AND t.token_hash = app_current_notification_token_hash()
         AND t.revoked_at IS NULL
    )
  );
CREATE POLICY notification_outbox_token_update ON notification_outbox
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM notification_tokens t
       WHERE t.workspace_id = notification_outbox.workspace_id
         AND t.token_hash = app_current_notification_token_hash()
         AND t.revoked_at IS NULL
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM notification_tokens t
       WHERE t.workspace_id = notification_outbox.workspace_id
         AND t.token_hash = app_current_notification_token_hash()
         AND t.revoked_at IS NULL
    )
  );

ALTER TABLE notification_outbox_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_outbox_items FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_outbox_items_tenant_access ON notification_outbox_items
  FOR ALL
  USING (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  )
  WITH CHECK (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  );
CREATE POLICY notification_outbox_items_token_select ON notification_outbox_items
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM notification_tokens t
       WHERE t.workspace_id = notification_outbox_items.workspace_id
         AND t.token_hash = app_current_notification_token_hash()
         AND t.revoked_at IS NULL
    )
  );
CREATE POLICY notification_items_token_select ON notification_items
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM notification_tokens t
       WHERE t.workspace_id = notification_items.workspace_id
         AND t.token_hash = app_current_notification_token_hash()
         AND t.revoked_at IS NULL
    )
  );
CREATE POLICY notification_items_token_update ON notification_items
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM notification_tokens t
       WHERE t.workspace_id = notification_items.workspace_id
         AND t.token_hash = app_current_notification_token_hash()
         AND t.revoked_at IS NULL
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM notification_tokens t
       WHERE t.workspace_id = notification_items.workspace_id
         AND t.token_hash = app_current_notification_token_hash()
         AND t.revoked_at IS NULL
    )
  );
