-- Slice 5: a profile can have only one confirmed fact for a given type and
-- label. Rejected facts remain in the audit history and do not participate in
-- this uniqueness rule. Normalized labels avoid duplicate entries that differ
-- only by whitespace or case.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM profile_facts
     WHERE status = 'confirmed'
     GROUP BY workspace_id, profile_id, type, lower(btrim(key))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Confirmed profile facts must be unique by workspace, profile, type and label; resolve duplicates before applying 0008';
  END IF;
END
$$;

CREATE UNIQUE INDEX profile_facts_confirmed_label_unique
  ON profile_facts (workspace_id, profile_id, type, lower(btrim(key)))
  WHERE status = 'confirmed';
