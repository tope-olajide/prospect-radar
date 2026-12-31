-- Slice 8 follow-up: repair contribution references created before the
-- observation alias entity type was reconciled to "source_observation".
-- The provider arrays remain untouched; only the resolved mapping is refreshed.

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
ON CONFLICT (workspace_id, contribution_id, ref_type, legacy_value)
DO UPDATE SET
  resolution = EXCLUDED.resolution,
  resolved_opportunity_id = EXCLUDED.resolved_opportunity_id,
  resolved_observation_id = EXCLUDED.resolved_observation_id;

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
 AND la.entity_type IN ('source_observation', 'observation')
 AND la.legacy_id = btrim(ref.value)
LEFT JOIN source_observations alias
  ON alias.workspace_id = pc.workspace_id
 AND alias.id = la.entity_id
WHERE length(btrim(ref.value)) > 0
ON CONFLICT (workspace_id, contribution_id, ref_type, legacy_value)
DO UPDATE SET
  resolution = EXCLUDED.resolution,
  resolved_opportunity_id = EXCLUDED.resolved_opportunity_id,
  resolved_observation_id = EXCLUDED.resolved_observation_id;
