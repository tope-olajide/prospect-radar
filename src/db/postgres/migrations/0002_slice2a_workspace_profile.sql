-- Slice 2A (staging only): legacy owner/workspace preservation, profile facts,
-- onboarding state and track preferences. Evidence references are retained as
-- legacy text and linked in 2B; RLS and composite tenant constraints remain
-- intentionally deferred to Slice 4.

ALTER TABLE workspaces ADD COLUMN settings_json jsonb;

CREATE TABLE legacy_aliases (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  entity_type text NOT NULL,
  legacy_id text NOT NULL,
  entity_id uuid NOT NULL,
  preserved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, entity_type, legacy_id),
  CONSTRAINT legacy_aliases_legacy_id_present CHECK (length(btrim(legacy_id)) > 0)
);

CREATE INDEX legacy_aliases_entity
  ON legacy_aliases (workspace_id, entity_type, entity_id);

CREATE TABLE profiles (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL UNIQUE REFERENCES workspaces(id) ON DELETE CASCADE,
  display_name text,
  headline text,
  location text,
  timezone text NOT NULL DEFAULT 'UTC',
  summary text,
  ai_processing_consent boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL,
  CONSTRAINT profiles_workspace_id_unique UNIQUE (workspace_id, id)
);

CREATE TABLE profile_facts (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL,
  type text NOT NULL,
  key text NOT NULL,
  value_json jsonb NOT NULL,
  source_type text NOT NULL,
  evidence_item_id uuid,
  legacy_evidence_item_id text,
  confidence text NOT NULL,
  status text NOT NULL CHECK (status IN ('proposed', 'confirmed', 'rejected')),
  confirmed_at timestamptz,
  checked_at timestamptz NOT NULL,
  CONSTRAINT profile_facts_profile_workspace
    FOREIGN KEY (workspace_id, profile_id)
    REFERENCES profiles (workspace_id, id) ON DELETE CASCADE
);

CREATE INDEX profile_facts_workspace_profile
  ON profile_facts (workspace_id, profile_id, status);
CREATE INDEX profile_facts_profile_checked
  ON profile_facts (profile_id, checked_at DESC);
CREATE INDEX profile_facts_legacy_evidence
  ON profile_facts (workspace_id, legacy_evidence_item_id)
  WHERE legacy_evidence_item_id IS NOT NULL;

CREATE TABLE onboarding_state (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  current_step integer NOT NULL DEFAULT 1,
  completed_steps_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  draft_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL,
  CONSTRAINT onboarding_state_current_step_range CHECK (current_step BETWEEN 1 AND 4),
  CONSTRAINT onboarding_state_completed_steps_array CHECK (jsonb_typeof(completed_steps_json) = 'array'),
  CONSTRAINT onboarding_state_draft_object CHECK (jsonb_typeof(draft_json) = 'object')
);

CREATE TABLE tracks (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL,
  type text NOT NULL CHECK (type IN ('career', 'client', 'project', 'growth')),
  active boolean NOT NULL,
  preferences_json jsonb NOT NULL,
  scoring_weights_json jsonb NOT NULL,
  search_strategy_json jsonb NOT NULL,
  updated_at timestamptz NOT NULL,
  CONSTRAINT tracks_profile_type_unique UNIQUE (profile_id, type),
  CONSTRAINT tracks_profile_workspace
    FOREIGN KEY (workspace_id, profile_id)
    REFERENCES profiles (workspace_id, id) ON DELETE CASCADE
);

CREATE INDEX tracks_workspace_profile ON tracks (workspace_id, profile_id);
