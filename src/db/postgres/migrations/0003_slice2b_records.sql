-- Slice 2B (staging only): evidence and lineage, opportunities, documents,
-- discovery, usage and job/outbox state. The legacy row is retained in full in
-- legacy_record_json; the mapped columns support tenant-scoped reads and
-- relationships. RLS remains deferred to Slice 4, but every relationship below
-- carries workspace_id in its key.

ALTER TABLE profile_facts
  ADD CONSTRAINT profile_facts_workspace_id_key UNIQUE (workspace_id, id);
ALTER TABLE tracks
  ADD CONSTRAINT tracks_workspace_id_key UNIQUE (workspace_id, id);

CREATE TABLE evidence_files (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  box_file_id text NOT NULL,
  box_version text NOT NULL,
  folder_id text NOT NULL,
  name text NOT NULL,
  mime text NOT NULL,
  size bigint NOT NULL CHECK (size >= 0),
  checksum text,
  indexed_at timestamptz,
  status text NOT NULL,
  last_seen_at timestamptz NOT NULL,
  legacy_record_json jsonb NOT NULL,
  CONSTRAINT evidence_files_workspace_id_key UNIQUE (workspace_id, id),
  CONSTRAINT evidence_files_box_identity UNIQUE (workspace_id, box_file_id, box_version)
);
CREATE INDEX evidence_files_workspace_status
  ON evidence_files (workspace_id, status, last_seen_at);

CREATE TABLE evidence_items (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  evidence_file_id uuid NOT NULL,
  type text NOT NULL,
  text text NOT NULL,
  source_location_json jsonb NOT NULL,
  confidence text NOT NULL,
  status text NOT NULL,
  content_hash text NOT NULL,
  legacy_record_json jsonb NOT NULL,
  CONSTRAINT evidence_items_workspace_id_key UNIQUE (workspace_id, id),
  CONSTRAINT evidence_items_file_workspace
    FOREIGN KEY (workspace_id, evidence_file_id)
    REFERENCES evidence_files (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX evidence_items_workspace_file
  ON evidence_items (workspace_id, evidence_file_id, status);

ALTER TABLE profile_facts
  ADD CONSTRAINT profile_facts_evidence_item_workspace
  FOREIGN KEY (workspace_id, evidence_item_id)
  REFERENCES evidence_items (workspace_id, id);

CREATE TABLE fact_evidence (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  profile_fact_id uuid NOT NULL,
  evidence_item_id uuid NOT NULL,
  evidence_file_id uuid NOT NULL,
  box_version text NOT NULL,
  relationship text NOT NULL CHECK (relationship IN ('supports', 'conflicts')),
  source_location_json jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  legacy_record_json jsonb NOT NULL,
  CONSTRAINT fact_evidence_fact_workspace
    FOREIGN KEY (workspace_id, profile_fact_id)
    REFERENCES profile_facts (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT fact_evidence_item_workspace
    FOREIGN KEY (workspace_id, evidence_item_id)
    REFERENCES evidence_items (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT fact_evidence_file_workspace
    FOREIGN KEY (workspace_id, evidence_file_id)
    REFERENCES evidence_files (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT fact_evidence_identity UNIQUE
    (workspace_id, profile_fact_id, evidence_item_id, relationship)
);
CREATE INDEX fact_evidence_workspace_fact
  ON fact_evidence (workspace_id, profile_fact_id);
CREATE INDEX fact_evidence_workspace_file
  ON fact_evidence (workspace_id, evidence_file_id);

CREATE TABLE review_flags (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  reason text NOT NULL,
  detail_json jsonb NOT NULL,
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL,
  resolved_at timestamptz,
  legacy_record_json jsonb NOT NULL
);
CREATE INDEX review_flags_workspace_status
  ON review_flags (workspace_id, status, created_at);

CREATE TABLE opportunities (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title text NOT NULL,
  url text NOT NULL,
  canonical_url text,
  external_id text,
  provider text,
  source text NOT NULL,
  type text NOT NULL,
  organization text,
  description text,
  location text,
  work_mode text,
  compensation_json jsonb,
  status text NOT NULL,
  stage text NOT NULL DEFAULT 'new',
  availability text NOT NULL DEFAULT 'unknown',
  classification text,
  priority text,
  score double precision,
  score_json jsonb,
  explanation text,
  requirements_json jsonb,
  project_details_json jsonb,
  eligibility_json jsonb,
  submission_rules text,
  deliverables_json jsonb,
  contact_json jsonb,
  signal_kind text,
  potential_fit boolean NOT NULL DEFAULT false,
  next_action text,
  published_at timestamptz,
  deadline_at timestamptz,
  first_seen_at timestamptz,
  verified_at timestamptz,
  created_at timestamptz NOT NULL,
  updated_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  legacy_record_json jsonb NOT NULL,
  CONSTRAINT opportunities_workspace_id_key UNIQUE (workspace_id, id)
);
CREATE INDEX opportunities_workspace_identity
  ON opportunities (workspace_id, provider, external_id);
CREATE INDEX opportunities_workspace_radar
  ON opportunities (workspace_id, stage, priority, updated_at);
CREATE INDEX opportunities_workspace_canonical
  ON opportunities (workspace_id, canonical_url);

CREATE TABLE opportunity_tracks (
  opportunity_id uuid NOT NULL,
  track_id uuid NOT NULL,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  assessment_json jsonb NOT NULL,
  score double precision,
  priority text,
  updated_at timestamptz NOT NULL,
  legacy_record_json jsonb NOT NULL,
  PRIMARY KEY (opportunity_id, track_id),
  CONSTRAINT opportunity_tracks_opportunity_workspace
    FOREIGN KEY (workspace_id, opportunity_id)
    REFERENCES opportunities (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT opportunity_tracks_track_workspace
    FOREIGN KEY (workspace_id, track_id)
    REFERENCES tracks (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX opportunity_tracks_workspace_track
  ON opportunity_tracks (workspace_id, track_id, updated_at);

CREATE TABLE source_observations (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL,
  provider text NOT NULL,
  source_url text NOT NULL,
  canonical_url text NOT NULL,
  application_url text,
  external_id text,
  excerpt text NOT NULL,
  observed_at timestamptz NOT NULL,
  published_at timestamptz,
  verified_at timestamptz,
  verification_status text NOT NULL DEFAULT 'unverified',
  primary_source boolean NOT NULL DEFAULT false,
  signal_type text,
  direct_request boolean NOT NULL DEFAULT false,
  legacy_record_json jsonb NOT NULL,
  CONSTRAINT source_observations_opportunity_workspace
    FOREIGN KEY (workspace_id, opportunity_id)
    REFERENCES opportunities (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT source_observations_identity UNIQUE
    (workspace_id, opportunity_id, provider, source_url)
);
CREATE INDEX source_observations_workspace_opportunity
  ON source_observations (workspace_id, opportunity_id, observed_at);

CREATE TABLE business_signals (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('direct_request', 'inferred_need')),
  title text NOT NULL,
  excerpt text NOT NULL,
  source_url text NOT NULL,
  observed_at timestamptz NOT NULL,
  contact_json jsonb,
  service_fit_json jsonb NOT NULL,
  discovery_question text,
  created_at timestamptz NOT NULL,
  legacy_record_json jsonb NOT NULL,
  CONSTRAINT business_signals_opportunity_workspace
    FOREIGN KEY (workspace_id, opportunity_id)
    REFERENCES opportunities (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX business_signals_workspace_opportunity
  ON business_signals (workspace_id, opportunity_id, observed_at);

CREATE TABLE jobs (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL,
  payload_json jsonb NOT NULL,
  dedupe_key text NOT NULL,
  state text NOT NULL,
  available_at timestamptz NOT NULL,
  lease_owner text,
  lease_until timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  lease_token text,
  legacy_record_json jsonb NOT NULL,
  CONSTRAINT jobs_workspace_id_key UNIQUE (workspace_id, id),
  CONSTRAINT jobs_workspace_dedupe UNIQUE (workspace_id, dedupe_key)
);
CREATE INDEX jobs_workspace_claim
  ON jobs (workspace_id, state, available_at, created_at);

CREATE TABLE runs (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL,
  status text NOT NULL,
  instruction text,
  track_ids_json jsonb NOT NULL,
  budget_json jsonb NOT NULL,
  plan_json jsonb NOT NULL,
  status_detail text,
  pause_requested boolean NOT NULL DEFAULT false,
  cancel_requested boolean NOT NULL DEFAULT false,
  started_at timestamptz,
  finished_at timestamptz,
  result_json jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  legacy_record_json jsonb NOT NULL,
  CONSTRAINT runs_workspace_id_key UNIQUE (workspace_id, id)
);
CREATE INDEX runs_workspace_created
  ON runs (workspace_id, created_at);

CREATE TABLE run_jobs (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  run_id uuid NOT NULL,
  job_id uuid NOT NULL,
  legacy_record_json jsonb NOT NULL,
  PRIMARY KEY (run_id, job_id),
  CONSTRAINT run_jobs_run_workspace
    FOREIGN KEY (workspace_id, run_id)
    REFERENCES runs (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT run_jobs_job_workspace
    FOREIGN KEY (workspace_id, job_id)
    REFERENCES jobs (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX run_jobs_workspace_run ON run_jobs (workspace_id, run_id);

CREATE TABLE run_steps (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  run_id uuid NOT NULL,
  step_key text NOT NULL,
  status text NOT NULL,
  step_name text NOT NULL,
  duration_ms integer NOT NULL DEFAULT 0,
  checkpoint_json jsonb NOT NULL,
  input_json jsonb NOT NULL,
  output_json jsonb NOT NULL,
  artifact_refs_json jsonb NOT NULL,
  error text,
  attempt integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL,
  legacy_record_json jsonb NOT NULL,
  PRIMARY KEY (run_id, step_key),
  CONSTRAINT run_steps_run_workspace
    FOREIGN KEY (workspace_id, run_id)
    REFERENCES runs (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX run_steps_workspace_run ON run_steps (workspace_id, run_id, updated_at);

CREATE TABLE outbox (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  type text NOT NULL,
  payload_json jsonb NOT NULL,
  status text NOT NULL,
  created_at timestamptz NOT NULL,
  legacy_record_json jsonb NOT NULL
);
CREATE INDEX outbox_workspace_status ON outbox (workspace_id, status, created_at);

CREATE TABLE worker_leases (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  job_id uuid NOT NULL,
  token text NOT NULL,
  expires_at timestamptz NOT NULL,
  legacy_record_json jsonb NOT NULL,
  CONSTRAINT worker_leases_job_workspace
    FOREIGN KEY (workspace_id, job_id)
    REFERENCES jobs (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT worker_leases_job_identity UNIQUE (workspace_id, job_id)
);
CREATE INDEX worker_leases_workspace_expiry
  ON worker_leases (workspace_id, expires_at);

CREATE TABLE provider_contributions (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  run_id uuid,
  step_key text,
  provider text NOT NULL,
  operation text NOT NULL,
  decision text NOT NULL,
  reason text NOT NULL,
  outcome text NOT NULL DEFAULT 'started',
  usage_unit text NOT NULL DEFAULT 'request',
  estimated_units integer NOT NULL DEFAULT 0,
  actual_units integer,
  usage_provenance text NOT NULL DEFAULT 'unknown',
  cache_hit boolean NOT NULL DEFAULT false,
  fixture boolean NOT NULL DEFAULT false,
  opportunity_ids_json jsonb NOT NULL,
  observation_ids_json jsonb NOT NULL,
  error_message text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  legacy_record_json jsonb NOT NULL,
  CONSTRAINT provider_contributions_run_workspace
    FOREIGN KEY (workspace_id, run_id)
    REFERENCES runs (workspace_id, id)
);
CREATE INDEX provider_contributions_workspace_run
  ON provider_contributions (workspace_id, run_id, created_at);

CREATE TABLE packets (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL,
  version integer NOT NULL,
  document_types_json jsonb NOT NULL,
  selections_json jsonb NOT NULL,
  requirements_json jsonb NOT NULL,
  reason text NOT NULL,
  facts_json jsonb NOT NULL,
  gaps_json jsonb NOT NULL,
  created_from_packet_id uuid,
  created_at timestamptz NOT NULL,
  legacy_record_json jsonb NOT NULL,
  CONSTRAINT packets_workspace_id_key UNIQUE (workspace_id, id),
  CONSTRAINT packets_opportunity_workspace
    FOREIGN KEY (workspace_id, opportunity_id)
    REFERENCES opportunities (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT packets_created_from_workspace
    FOREIGN KEY (workspace_id, created_from_packet_id)
    REFERENCES packets (workspace_id, id)
);
CREATE INDEX packets_workspace_opportunity
  ON packets (workspace_id, opportunity_id, version);

CREATE TABLE generated_documents (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  opportunity_id uuid,
  packet_id uuid,
  type text NOT NULL,
  template_version text NOT NULL,
  revision integer NOT NULL,
  content text NOT NULL,
  status text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  legacy_record_json jsonb NOT NULL,
  CONSTRAINT generated_documents_workspace_id_key UNIQUE (workspace_id, id),
  CONSTRAINT generated_documents_opportunity_workspace
    FOREIGN KEY (workspace_id, opportunity_id)
    REFERENCES opportunities (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT generated_documents_packet_workspace
    FOREIGN KEY (workspace_id, packet_id)
    REFERENCES packets (workspace_id, id)
);
CREATE INDEX generated_documents_workspace_opportunity
  ON generated_documents (workspace_id, opportunity_id, updated_at);

CREATE TABLE generated_document_facts (
  document_id uuid NOT NULL,
  profile_fact_id uuid NOT NULL,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  evidence_file_id uuid,
  box_version text,
  legacy_record_json jsonb NOT NULL,
  PRIMARY KEY (document_id, profile_fact_id),
  CONSTRAINT generated_document_facts_document_workspace
    FOREIGN KEY (workspace_id, document_id)
    REFERENCES generated_documents (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT generated_document_facts_fact_workspace
    FOREIGN KEY (workspace_id, profile_fact_id)
    REFERENCES profile_facts (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT generated_document_facts_file_workspace
    FOREIGN KEY (workspace_id, evidence_file_id)
    REFERENCES evidence_files (workspace_id, id)
);
CREATE INDEX generated_document_facts_workspace_fact
  ON generated_document_facts (workspace_id, profile_fact_id);

CREATE TABLE document_revisions (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  document_id uuid NOT NULL,
  version integer NOT NULL,
  content text NOT NULL,
  status text NOT NULL,
  created_at timestamptz NOT NULL,
  prompt_version text,
  evidence_refs_json jsonb NOT NULL,
  content_hash text,
  review_note text,
  reviewed_at timestamptz,
  legacy_record_json jsonb NOT NULL,
  CONSTRAINT document_revisions_document_workspace
    FOREIGN KEY (workspace_id, document_id)
    REFERENCES generated_documents (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX document_revisions_workspace_document
  ON document_revisions (workspace_id, document_id, version);

CREATE TABLE provider_policies (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  priority integer NOT NULL DEFAULT 100,
  free_only boolean NOT NULL DEFAULT true,
  verified_free boolean NOT NULL DEFAULT false,
  connection_state text NOT NULL DEFAULT 'untested',
  allowed_operations_json jsonb NOT NULL,
  limits_json jsonb NOT NULL,
  verified_at timestamptz,
  expires_at timestamptz,
  safety_reserve_json jsonb NOT NULL,
  policy_revision integer NOT NULL DEFAULT 1,
  last_checked_at timestamptz,
  updated_at timestamptz NOT NULL,
  legacy_record_json jsonb NOT NULL,
  PRIMARY KEY (workspace_id, provider)
);

CREATE TABLE provider_cache (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider text NOT NULL,
  operation text NOT NULL,
  cache_key text NOT NULL,
  result_json jsonb NOT NULL,
  policy_revision integer NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  legacy_record_json jsonb NOT NULL,
  PRIMARY KEY (workspace_id, provider, operation, cache_key)
);

CREATE TABLE connector_readiness (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider text NOT NULL,
  operation text NOT NULL,
  state text NOT NULL,
  last_probe_at timestamptz,
  last_success_at timestamptz,
  result_reference text,
  usage_provenance text,
  detail text,
  updated_at timestamptz NOT NULL,
  legacy_record_json jsonb NOT NULL,
  PRIMARY KEY (workspace_id, provider, operation)
);

CREATE TABLE usage_ledger (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider text NOT NULL,
  account_scope text NOT NULL,
  operation text NOT NULL,
  unit_type text NOT NULL,
  units integer NOT NULL,
  estimated integer NOT NULL,
  reservation_key text,
  run_id uuid,
  status text NOT NULL,
  estimated_units integer,
  actual_units integer,
  policy_revision integer NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz,
  legacy_record_json jsonb NOT NULL,
  CONSTRAINT usage_ledger_run_workspace
    FOREIGN KEY (workspace_id, run_id)
    REFERENCES runs (workspace_id, id)
);
CREATE UNIQUE INDEX usage_ledger_workspace_reservation
  ON usage_ledger (workspace_id, reservation_key)
  WHERE reservation_key IS NOT NULL;
CREATE INDEX usage_ledger_workspace_run
  ON usage_ledger (workspace_id, run_id);
CREATE INDEX usage_ledger_workspace_provider
  ON usage_ledger (workspace_id, provider, created_at);
