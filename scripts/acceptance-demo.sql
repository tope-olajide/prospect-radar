BEGIN;

DO $$
DECLARE
  ws uuid;
  owner_id uuid;
  prof uuid;
  conn uuid;
  file_id uuid;
  item_id uuid;
  f1 uuid;
  f2 uuid;
  opp1 uuid;
  opp2 uuid;
  opp3 uuid;
  doc_id uuid;
  doc2_id uuid;
  track_career uuid;
  track_client uuid;
  track_project uuid;
BEGIN
  SELECT id INTO ws FROM workspaces LIMIT 1;
  SELECT user_id INTO owner_id FROM workspace_memberships WHERE workspace_id = ws ORDER BY (role = 'owner') DESC LIMIT 1;

  INSERT INTO profiles (id, workspace_id, display_name, headline, location, timezone, summary, updated_at)
  VALUES (gen_random_uuid(), ws, 'Ada Adeyemi', 'Product designer and research lead',
          'Lagos, Nigeria', 'Africa/Lagos',
          'Product designer with a focus on research, prototyping and launching new services.',
          now())
  ON CONFLICT (workspace_id) DO UPDATE
    SET display_name = EXCLUDED.display_name,
        headline = EXCLUDED.headline,
        location = EXCLUDED.location,
        timezone = EXCLUDED.timezone,
        summary = EXCLUDED.summary,
        updated_at = now()
  RETURNING id INTO prof;

  INSERT INTO tracks (id, workspace_id, profile_id, type, active, preferences_json, scoring_weights_json, search_strategy_json, updated_at)
  VALUES
    (gen_random_uuid(), ws, prof, 'career', true,
     '{"roles":["Product Designer","Design Lead"],"locations":["Remote"],"seniority":"Mid to senior"}'::jsonb,
     '{}'::jsonb, '{}'::jsonb, now()),
    (gen_random_uuid(), ws, prof, 'client', true,
     '{"services":["Product discovery","UX research"],"engagement":"Project"}'::jsonb,
     '{}'::jsonb, '{}'::jsonb, now()),
    (gen_random_uuid(), ws, prof, 'project', true,
     '{"interests":["Civic technology","Education"]}'::jsonb,
     '{}'::jsonb, '{}'::jsonb, now())
  ON CONFLICT (workspace_id, type) DO UPDATE
    SET active = EXCLUDED.active,
        preferences_json = EXCLUDED.preferences_json,
        updated_at = now();

  INSERT INTO box_connections
    (id, workspace_id, owner_user_id, provider_subject, encrypted_access_token,
     token_key_id, scopes_json, status, created_at, updated_at)
  VALUES
    (gen_random_uuid(), ws, owner_id, 'legacy:' || ws::text, '', 'legacy',
     '[]'::jsonb, 'legacy', now(), now())
  ON CONFLICT (workspace_id, provider_subject) DO UPDATE SET updated_at = now()
  RETURNING id INTO conn;

  IF conn IS NULL THEN
    SELECT id INTO conn FROM box_connections
     WHERE workspace_id = ws AND provider_subject = 'legacy:' || ws::text;
  END IF;

  INSERT INTO evidence_files
    (id, workspace_id, box_connection_id, box_file_id, box_version, folder_id, name, mime,
     size, indexed_at, status, last_seen_at, legacy_record_json)
  VALUES
    (gen_random_uuid(), ws, conn, 'career-history', '1', 'career',
     'Career history and impact.txt', 'text/plain', 4180, now(), 'indexed', now(), '{}'::jsonb)
  ON CONFLICT (workspace_id, box_file_id, box_version) DO UPDATE
    SET box_connection_id = EXCLUDED.box_connection_id,
        indexed_at = now(),
        status = EXCLUDED.status,
        last_seen_at = now()
  RETURNING id INTO file_id;

  INSERT INTO evidence_items
    (id, workspace_id, evidence_file_id, type, text, source_location_json,
     confidence, status, content_hash, legacy_record_json)
  VALUES
    (gen_random_uuid(), ws, file_id, 'text',
     'Ada led a 12-person product team through discovery for a new savings service and launched the pilot to 4,000 customers.',
     '{}'::jsonb, '1', 'indexed', 'seed-career-1', '{}'::jsonb)
  ON CONFLICT (workspace_id, id) DO NOTHING
  RETURNING id INTO item_id;

  IF item_id IS NULL THEN
    SELECT id INTO item_id FROM evidence_items
     WHERE workspace_id = ws AND evidence_file_id = file_id
     ORDER BY id LIMIT 1;
  END IF;

  INSERT INTO profile_facts
    (id, workspace_id, profile_id, type, key, value_json, source_type,
     evidence_item_id, confidence, status, confirmed_at, checked_at)
  VALUES
    (gen_random_uuid(), ws, prof, 'experience', 'savings_service_pilot',
     '"Led discovery and launched a savings service pilot to 4,000 customers."'::jsonb,
     'gemini', item_id, '0.9', 'confirmed', now(), now())
  ON CONFLICT (workspace_id, profile_id, type, lower(btrim(key))) WHERE status = 'confirmed' DO NOTHING;

  INSERT INTO profile_facts
    (id, workspace_id, profile_id, type, key, value_json, source_type,
     evidence_item_id, confidence, status, checked_at)
  VALUES
    (gen_random_uuid(), ws, prof, 'skills', 'research_leadership',
     '"Research leadership"'::jsonb, 'gemini', item_id, '0.8', 'proposed', now())
  ON CONFLICT (workspace_id, id) DO NOTHING;

  SELECT id INTO f1 FROM profile_facts
   WHERE workspace_id = ws AND key = 'savings_service_pilot' LIMIT 1;
  SELECT id INTO f2 FROM profile_facts
   WHERE workspace_id = ws AND key = 'research_leadership' LIMIT 1;

  INSERT INTO opportunities
    (id, workspace_id, title, url, source, type, organization, description, location,
     work_mode, status, stage, potential_fit, score, explanation, created_at, updated_at, legacy_record_json)
  VALUES
    (gen_random_uuid(), ws, 'Senior Product Designer, Savings', 'https://example.test/careers/savings-designer',
     'demo', 'career', 'Northstar Bank',
     'Design end-to-end savings journeys, lead research and partner with engineering on a new mobile proposition.',
     'Remote', 'remote', 'active', 'new', true, 86,
     'Strong keyword match for senior product designer, research and savings.', now(), now(), '{}'::jsonb)
  ON CONFLICT (id) DO NOTHING
  RETURNING id INTO opp1;

  IF opp1 IS NULL THEN
    SELECT id INTO opp1 FROM opportunities WHERE workspace_id = ws AND url = 'https://example.test/careers/savings-designer';
  END IF;

  INSERT INTO opportunities
    (id, workspace_id, title, url, source, type, organization, description, location,
     work_mode, status, stage, potential_fit, score, explanation, created_at, updated_at, legacy_record_json)
  VALUES
    (gen_random_uuid(), ws, 'Independent UX research sprint', 'https://example.test/projects/ux-research-sprint',
     'demo', 'project', 'Open Civic Lab',
     'Six-week discovery engagement to map how residents access local services.',
     'Remote', 'remote', 'active', 'new', true, 74,
     'Possible keyword match for discovery and research.', now(), now(), '{}'::jsonb)
  ON CONFLICT (id) DO NOTHING
  RETURNING id INTO opp2;

  IF opp2 IS NULL THEN
    SELECT id INTO opp2 FROM opportunities WHERE workspace_id = ws AND url = 'https://example.test/projects/ux-research-sprint';
  END IF;

  INSERT INTO opportunities
    (id, workspace_id, title, url, source, type, organization, description, location,
     work_mode, status, stage, potential_fit, score, explanation, created_at, updated_at, legacy_record_json)
  VALUES
    (gen_random_uuid(), ws, 'Design systems consultant', 'https://example.test/clients/design-systems',
     'demo', 'client', 'Tempo Health',
     'Short engagement to create a design system for a growing care team.',
     'London', 'hybrid', 'active', 'new', false, 38,
     'Weak keyword match for product design.', now(), now(), '{}'::jsonb)
  ON CONFLICT (id) DO NOTHING
  RETURNING id INTO opp3;

  IF opp3 IS NULL THEN
    SELECT id INTO opp3 FROM opportunities WHERE workspace_id = ws AND url = 'https://example.test/clients/design-systems';
  END IF;

  INSERT INTO pipeline_records
    (id, workspace_id, opportunity_id, track_type, stage, notes, next_action,
     next_action_due_at, created_by_user_id, created_at, updated_at)
  VALUES
    (gen_random_uuid(), ws, opp1, 'career', 'preparing', 'Strong fit. Referral through former colleague.',
     'Tailor CV to savings experience', now() + interval '3 days', owner_id, now(), now())
  ON CONFLICT (workspace_id, opportunity_id) DO NOTHING;

  INSERT INTO notification_items
    (id, workspace_id, opportunity_id, title, match_reasons_json, status, created_at)
  SELECT gen_random_uuid(), ws, opp1, 'Strong match: Senior Product Designer, Savings',
         '["Senior product designer","Savings experience"]'::jsonb, 'unread', now()
  WHERE NOT EXISTS (
    SELECT 1 FROM notification_items WHERE workspace_id = ws AND opportunity_id = opp1
  );

  INSERT INTO generated_documents
    (id, workspace_id, opportunity_id, type, template_version, revision, content, status, created_at, updated_at, legacy_record_json)
  VALUES
    (gen_random_uuid(), ws, opp1, 'cover_letter', 'seed-v1', 1,
     'Dear Northstar Bank team,\n\nI am excited to apply for the Senior Product Designer role. I led discovery and a 4,000-customer pilot for a savings service, and I would bring that research-led approach to your mobile proposition.\n\nThank you,\nAda Adeyemi',
     'pending_approval', now(), now(), '{}'::jsonb)
  ON CONFLICT (workspace_id, id) DO NOTHING
  RETURNING id INTO doc_id;

  IF doc_id IS NULL THEN
    SELECT id INTO doc_id FROM generated_documents WHERE workspace_id = ws AND opportunity_id = opp1 ORDER BY created_at DESC LIMIT 1;
  END IF;

  INSERT INTO document_revisions
    (id, workspace_id, document_id, version, content, status, created_at, prompt_version, evidence_refs_json, content_hash, legacy_record_json)
  SELECT gen_random_uuid(), ws, doc_id, 1, content, 'draft', now(), 'seed-v1', '[]'::jsonb, md5(content), '{}'::jsonb
  FROM generated_documents WHERE id = doc_id
  AND NOT EXISTS (SELECT 1 FROM document_revisions WHERE workspace_id = ws AND document_id = doc_id AND version = 1);

  INSERT INTO generated_document_facts (document_id, profile_fact_id, workspace_id, evidence_file_id, box_version, legacy_record_json)
  SELECT doc_id, f1, ws, file_id, '1', '{}'::jsonb FROM generated_documents WHERE id = doc_id AND NOT EXISTS (
    SELECT 1 FROM generated_document_facts WHERE document_id = doc_id AND profile_fact_id = f1
  );

  INSERT INTO generated_documents
    (id, workspace_id, opportunity_id, type, template_version, revision, content, status, created_at, updated_at, legacy_record_json)
  VALUES
    (gen_random_uuid(), ws, opp2, 'proposal', 'seed-v1', 1,
     'UX research sprint proposal for Open Civic Lab.\n\nA six-week plan starting with resident interviews, then sense-making and an actionable opportunity map.',
     'approved', now(), now(), '{}'::jsonb)
  ON CONFLICT (workspace_id, id) DO NOTHING
  RETURNING id INTO doc2_id;

  IF doc2_id IS NULL THEN
    SELECT id INTO doc2_id FROM generated_documents WHERE workspace_id = ws AND opportunity_id = opp2 ORDER BY created_at DESC LIMIT 1;
  END IF;

  INSERT INTO document_revisions
    (id, workspace_id, document_id, version, content, status, created_at, prompt_version, evidence_refs_json, content_hash, review_note, reviewed_at, legacy_record_json)
  SELECT gen_random_uuid(), ws, doc2_id, 1, content, 'approved', now(), 'seed-v1', '[]'::jsonb, md5(content),
         'Reviewed and approved for this revision.', now(), '{}'::jsonb
  FROM generated_documents WHERE id = doc2_id
  AND NOT EXISTS (SELECT 1 FROM document_revisions WHERE workspace_id = ws AND document_id = doc2_id AND version = 1);
END $$;

COMMIT;
