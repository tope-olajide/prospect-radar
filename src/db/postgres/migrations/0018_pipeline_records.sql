-- Connected pursuit workflow: an opportunity the customer chooses to pursue
-- becomes a first-class pipeline record with a track-appropriate stage and an
-- append-only stage history. Opportunities themselves remain discovery results;
-- pipeline records are the customer's decision and progress.

CREATE TABLE pipeline_records (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL,
  track_type text NOT NULL CHECK (track_type IN ('career', 'client', 'project')),
  stage text NOT NULL,
  notes text NOT NULL DEFAULT '',
  next_action text,
  next_action_due_at timestamptz,
  created_by_user_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CONSTRAINT pipeline_records_workspace_id_key UNIQUE (workspace_id, id),
  CONSTRAINT pipeline_records_workspace_opportunity UNIQUE (workspace_id, opportunity_id),
  CONSTRAINT pipeline_records_opportunity_workspace
    FOREIGN KEY (workspace_id, opportunity_id)
    REFERENCES opportunities (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX pipeline_records_workspace_track_stage
  ON pipeline_records (workspace_id, track_type, stage, updated_at);

CREATE TABLE pipeline_stage_events (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  pipeline_record_id uuid NOT NULL,
  from_stage text,
  to_stage text NOT NULL,
  note text,
  actor_user_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pipeline_stage_events_record_workspace
    FOREIGN KEY (workspace_id, pipeline_record_id)
    REFERENCES pipeline_records (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX pipeline_stage_events_workspace_record
  ON pipeline_stage_events (workspace_id, pipeline_record_id, created_at);

-- Preserve any opportunity that was already being pursued in the legacy single
-- stage field. New rows always start from an explicit customer choice.
INSERT INTO pipeline_records
  (id, workspace_id, opportunity_id, track_type, stage, notes, created_at,
   updated_at, version)
SELECT gen_random_uuid(),
       o.workspace_id,
       o.id,
       CASE
         WHEN o.type IN ('career', 'job', 'employment') THEN 'career'
         WHEN o.type IN ('client', 'client_acquisition') THEN 'client'
         ELSE 'project'
       END,
       CASE
         WHEN o.type IN ('career', 'job', 'employment') THEN
           CASE o.stage
             WHEN 'applied' THEN 'applied'
             WHEN 'interview' THEN 'interviewing'
             WHEN 'proposal' THEN 'offer'
             WHEN 'negotiation' THEN 'offer'
             WHEN 'won' THEN 'won'
             WHEN 'lost' THEN 'lost'
             WHEN 'archived' THEN 'withdrawn'
             WHEN 'dismissed' THEN 'withdrawn'
             WHEN 'qualified' THEN 'saved'
             WHEN 'prepared' THEN 'preparing'
             ELSE 'saved'
           END
         WHEN o.type IN ('client', 'client_acquisition') THEN
           CASE o.stage
             WHEN 'contacted' THEN 'contacted'
             WHEN 'interview' THEN 'discussion'
             WHEN 'proposal' THEN 'proposal'
             WHEN 'negotiation' THEN 'negotiation'
             WHEN 'won' THEN 'won'
             WHEN 'lost' THEN 'lost'
             WHEN 'archived' THEN 'withdrawn'
             WHEN 'dismissed' THEN 'withdrawn'
             ELSE 'saved'
           END
         ELSE
           CASE o.stage
             WHEN 'applied' THEN 'proposal'
             WHEN 'proposal' THEN 'proposal'
             WHEN 'negotiation' THEN 'negotiation'
             WHEN 'won' THEN 'won'
             WHEN 'lost' THEN 'lost'
             WHEN 'archived' THEN 'withdrawn'
             WHEN 'dismissed' THEN 'withdrawn'
             ELSE 'saved'
           END
       END,
       '', o.created_at, COALESCE(o.updated_at, o.created_at), 1
  FROM opportunities o
 WHERE o.stage NOT IN ('new', 'review', 'dismissed', 'archived')
   AND o.status NOT IN ('dismissed', 'archived')
   AND o.type IN ('career', 'job', 'employment', 'client', 'client_acquisition', 'project');

INSERT INTO pipeline_stage_events
  (id, workspace_id, pipeline_record_id, from_stage, to_stage, note, created_at)
SELECT gen_random_uuid(), r.workspace_id, r.id, NULL, r.stage,
       'Imported from the previous opportunity stage', r.created_at
  FROM pipeline_records r;

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['pipeline_records', 'pipeline_stage_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (
         workspace_id = app_current_workspace_id()
         AND app_current_user_id() IS NOT NULL
       ) WITH CHECK (
         workspace_id = app_current_workspace_id()
         AND app_current_user_id() IS NOT NULL
       )',
      table_name || '_tenant_access',
      table_name
    );
  END LOOP;
END
$$;
