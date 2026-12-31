-- Slice 8 (staging only): explicit per-workspace Gemini consent history,
-- operator-defined budgets, idempotent usage attribution and resolved
-- provider-contribution references.

CREATE TABLE gemini_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  provider text NOT NULL CHECK (provider = 'gemini'),
  purpose text NOT NULL CHECK (purpose = 'profile_extraction'),
  policy_version text NOT NULL CHECK (length(btrim(policy_version)) > 0),
  policy_text text NOT NULL CHECK (length(btrim(policy_text)) > 0),
  status text NOT NULL CHECK (status IN ('granted', 'withdrawn')),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gemini_consents_actor_membership
    FOREIGN KEY (workspace_id, user_id)
    REFERENCES workspace_memberships (workspace_id, user_id) ON DELETE CASCADE
);
CREATE INDEX gemini_consents_workspace_latest
  ON gemini_consents (workspace_id, recorded_at DESC, id DESC);

CREATE TABLE gemini_budgets (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider = 'gemini'),
  unit_type text NOT NULL CHECK (unit_type = 'request'),
  period text NOT NULL CHECK (period IN ('daily', 'monthly', 'total')),
  reset_policy text NOT NULL DEFAULT 'calendar_utc'
    CHECK (reset_policy = 'calendar_utc'),
  limit_units bigint NOT NULL CHECK (limit_units >= 0),
  enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, provider)
);

ALTER TABLE usage_ledger
  ADD COLUMN request_id text,
  ADD COLUMN model text,
  ADD COLUMN route_path text,
  ADD COLUMN outcome text,
  ADD COLUMN settled_at timestamptz;

CREATE UNIQUE INDEX usage_ledger_workspace_request
  ON usage_ledger (workspace_id, request_id)
  WHERE request_id IS NOT NULL;

CREATE TABLE gemini_request_results (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  request_id text NOT NULL,
  facts_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, request_id),
  CONSTRAINT gemini_request_results_request_present
    CHECK (length(btrim(request_id)) > 0)
);

CREATE TABLE provider_contribution_refs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  contribution_id uuid NOT NULL,
  ref_type text NOT NULL CHECK (ref_type IN ('opportunity', 'observation')),
  legacy_value text NOT NULL CHECK (length(btrim(legacy_value)) > 0),
  resolution text NOT NULL
    CHECK (resolution IN ('resolved', 'already_mapped', 'unresolved')),
  resolved_opportunity_id uuid,
  resolved_observation_id uuid,
  preserved_legacy_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT provider_contribution_refs_identity
    UNIQUE (workspace_id, contribution_id, ref_type, legacy_value),
  CONSTRAINT provider_contribution_refs_contribution
    FOREIGN KEY (workspace_id, contribution_id)
    REFERENCES provider_contributions (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT provider_contribution_refs_opportunity
    FOREIGN KEY (workspace_id, resolved_opportunity_id)
    REFERENCES opportunities (workspace_id, id),
  CONSTRAINT provider_contribution_refs_observation
    FOREIGN KEY (workspace_id, resolved_observation_id)
    REFERENCES source_observations (workspace_id, id),
  CONSTRAINT provider_contribution_refs_shape CHECK (
    (ref_type = 'opportunity'
      AND resolved_observation_id IS NULL
      AND ((resolution = 'unresolved' AND resolved_opportunity_id IS NULL)
        OR (resolution <> 'unresolved' AND resolved_opportunity_id IS NOT NULL)))
    OR
    (ref_type = 'observation'
      AND resolved_opportunity_id IS NULL
      AND ((resolution = 'unresolved' AND resolved_observation_id IS NULL)
        OR (resolution <> 'unresolved' AND resolved_observation_id IS NOT NULL)))
  )
);
CREATE INDEX provider_contribution_refs_resolved
  ON provider_contribution_refs (workspace_id, ref_type, resolution);

-- Backfill contribution references from the imported arrays. The original
-- identifiers remain unchanged and available for audit; only resolved links
-- point at PostgreSQL records in the same workspace.
INSERT INTO provider_contribution_refs (
  workspace_id, contribution_id, ref_type, legacy_value, resolution,
  resolved_opportunity_id, resolved_observation_id, preserved_legacy_json
)
SELECT
  pc.workspace_id,
  pc.id,
  'opportunity',
  ref.value,
  CASE
    WHEN direct.id IS NOT NULL THEN 'already_mapped'
    WHEN alias.id IS NOT NULL THEN 'resolved'
    ELSE 'unresolved'
  END,
  COALESCE(direct.id, alias.id),
  NULL,
  jsonb_build_object('legacyValue', ref.value)
FROM provider_contributions pc
CROSS JOIN LATERAL jsonb_array_elements_text(pc.opportunity_ids_json) AS ref(value)
LEFT JOIN opportunities direct
  ON direct.workspace_id = pc.workspace_id
 AND direct.id::text = lower(btrim(ref.value))
LEFT JOIN legacy_aliases la
  ON la.workspace_id = pc.workspace_id
 AND la.entity_type = 'opportunity'
 AND la.legacy_id = btrim(ref.value)
LEFT JOIN opportunities alias
  ON alias.workspace_id = pc.workspace_id
 AND alias.id = la.entity_id
WHERE length(btrim(ref.value)) > 0
ON CONFLICT DO NOTHING;

INSERT INTO provider_contribution_refs (
  workspace_id, contribution_id, ref_type, legacy_value, resolution,
  resolved_opportunity_id, resolved_observation_id, preserved_legacy_json
)
SELECT
  pc.workspace_id,
  pc.id,
  'observation',
  ref.value,
  CASE
    WHEN direct.id IS NOT NULL THEN 'already_mapped'
    WHEN alias.id IS NOT NULL THEN 'resolved'
    ELSE 'unresolved'
  END,
  NULL,
  COALESCE(direct.id, alias.id),
  jsonb_build_object('legacyValue', ref.value)
FROM provider_contributions pc
CROSS JOIN LATERAL jsonb_array_elements_text(pc.observation_ids_json) AS ref(value)
LEFT JOIN source_observations direct
  ON direct.workspace_id = pc.workspace_id
 AND direct.id::text = lower(btrim(ref.value))
LEFT JOIN legacy_aliases la
  ON la.workspace_id = pc.workspace_id
 AND la.entity_type = 'observation'
 AND la.legacy_id = btrim(ref.value)
LEFT JOIN source_observations alias
  ON alias.workspace_id = pc.workspace_id
 AND alias.id = la.entity_id
WHERE length(btrim(ref.value)) > 0
ON CONFLICT DO NOTHING;

ALTER TABLE gemini_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE gemini_consents FORCE ROW LEVEL SECURITY;
CREATE POLICY gemini_consents_tenant_access ON gemini_consents
  FOR ALL
  USING (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  )
  WITH CHECK (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  );

ALTER TABLE gemini_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE gemini_budgets FORCE ROW LEVEL SECURITY;
CREATE POLICY gemini_budgets_tenant_access ON gemini_budgets
  FOR ALL
  USING (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  )
  WITH CHECK (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  );

ALTER TABLE gemini_request_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE gemini_request_results FORCE ROW LEVEL SECURITY;
CREATE POLICY gemini_request_results_tenant_access ON gemini_request_results
  FOR ALL
  USING (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  )
  WITH CHECK (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  );

ALTER TABLE provider_contribution_refs ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_contribution_refs FORCE ROW LEVEL SECURITY;
CREATE POLICY provider_contribution_refs_tenant_access ON provider_contribution_refs
  FOR ALL
  USING (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  )
  WITH CHECK (
    workspace_id = app_current_workspace_id()
    AND app_current_user_id() IS NOT NULL
  );
