import type Database from "better-sqlite3";
import {
  createLegacy2AFixture,
  type Legacy2AFixture,
} from "./postgres-legacy-2a-fixture";

const LEGACY_2B_SCHEMA = `
  CREATE TABLE evidence_files (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    box_file_id TEXT NOT NULL,
    box_version TEXT NOT NULL,
    folder_id TEXT NOT NULL,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size TEXT NOT NULL,
    checksum TEXT,
    indexed_at TEXT,
    status TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
  );
  CREATE TABLE evidence_items (
    id TEXT PRIMARY KEY,
    evidence_file_id TEXT NOT NULL,
    type TEXT NOT NULL,
    text TEXT NOT NULL,
    source_location_json TEXT NOT NULL,
    confidence TEXT NOT NULL,
    status TEXT NOT NULL,
    content_hash TEXT NOT NULL
  );
  CREATE TABLE fact_evidence (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    profile_fact_id TEXT NOT NULL,
    evidence_item_id TEXT NOT NULL,
    evidence_file_id TEXT NOT NULL,
    box_version TEXT NOT NULL,
    relationship TEXT NOT NULL,
    source_location_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE review_flags (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    detail_json TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    resolved_at TEXT
  );
  CREATE TABLE opportunities (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    canonical_url TEXT,
    external_id TEXT,
    provider TEXT,
    source TEXT NOT NULL,
    type TEXT NOT NULL,
    organization TEXT,
    description TEXT,
    location TEXT,
    work_mode TEXT,
    compensation_json TEXT,
    status TEXT NOT NULL,
    stage TEXT NOT NULL,
    availability TEXT NOT NULL,
    classification TEXT,
    priority TEXT,
    score REAL,
    score_json TEXT,
    explanation TEXT,
    requirements_json TEXT,
    project_details_json TEXT NOT NULL,
    eligibility_json TEXT NOT NULL,
    submission_rules TEXT,
    deliverables_json TEXT NOT NULL,
    contact_json TEXT,
    signal_kind TEXT,
    potential_fit INTEGER NOT NULL,
    next_action TEXT,
    published_at TEXT,
    deadline_at TEXT,
    first_seen_at TEXT,
    verified_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT,
    version INTEGER NOT NULL
  );
  CREATE TABLE opportunity_tracks (
    opportunity_id TEXT NOT NULL,
    track_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    assessment_json TEXT NOT NULL,
    score REAL,
    priority TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (opportunity_id, track_id)
  );
  CREATE TABLE source_observations (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    opportunity_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    source_url TEXT NOT NULL,
    canonical_url TEXT NOT NULL,
    application_url TEXT,
    external_id TEXT,
    excerpt TEXT NOT NULL,
    observed_at TEXT NOT NULL,
    published_at TEXT,
    verified_at TEXT,
    verification_status TEXT NOT NULL,
    primary_source INTEGER NOT NULL,
    signal_type TEXT,
    direct_request INTEGER NOT NULL
  );
  CREATE TABLE business_signals (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    opportunity_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    excerpt TEXT NOT NULL,
    source_url TEXT NOT NULL,
    observed_at TEXT NOT NULL,
    contact_json TEXT,
    service_fit_json TEXT NOT NULL,
    discovery_question TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE provider_contributions (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    run_id TEXT,
    step_key TEXT,
    provider TEXT NOT NULL,
    operation TEXT NOT NULL,
    decision TEXT NOT NULL,
    reason TEXT NOT NULL,
    outcome TEXT NOT NULL,
    usage_unit TEXT NOT NULL,
    estimated_units INTEGER NOT NULL,
    actual_units INTEGER,
    usage_provenance TEXT NOT NULL,
    cache_hit INTEGER NOT NULL,
    fixture INTEGER NOT NULL,
    opportunity_ids_json TEXT NOT NULL,
    observation_ids_json TEXT NOT NULL,
    error_message TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE generated_documents (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    opportunity_id TEXT,
    packet_id TEXT,
    type TEXT NOT NULL,
    template_version TEXT NOT NULL,
    revision INTEGER NOT NULL,
    content TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE generated_document_facts (
    document_id TEXT NOT NULL,
    profile_fact_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    evidence_file_id TEXT,
    box_version TEXT,
    PRIMARY KEY (document_id, profile_fact_id)
  );
  CREATE TABLE packets (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    opportunity_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    document_types_json TEXT NOT NULL,
    selections_json TEXT NOT NULL,
    requirements_json TEXT NOT NULL,
    reason TEXT NOT NULL,
    facts_json TEXT NOT NULL,
    gaps_json TEXT NOT NULL,
    created_from_packet_id TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE document_revisions (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    content TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    prompt_version TEXT,
    evidence_refs_json TEXT NOT NULL,
    content_hash TEXT,
    review_note TEXT,
    reviewed_at TEXT
  );
  CREATE TABLE provider_policies (
    workspace_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    priority INTEGER NOT NULL,
    free_only INTEGER NOT NULL,
    verified_free INTEGER NOT NULL,
    connection_state TEXT NOT NULL,
    allowed_operations_json TEXT NOT NULL,
    limits_json TEXT NOT NULL,
    verified_at TEXT,
    expires_at TEXT,
    safety_reserve_json TEXT NOT NULL,
    policy_revision INTEGER NOT NULL,
    last_checked_at TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, provider)
  );
  CREATE TABLE provider_cache (
    workspace_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    operation TEXT NOT NULL,
    cache_key TEXT NOT NULL,
    result_json TEXT NOT NULL,
    policy_revision INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, provider, operation, cache_key)
  );
  CREATE TABLE connector_readiness (
    workspace_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    operation TEXT NOT NULL,
    state TEXT NOT NULL,
    last_probe_at TEXT,
    last_success_at TEXT,
    result_reference TEXT,
    usage_provenance TEXT,
    detail TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, provider, operation)
  );
  CREATE TABLE usage_ledger (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    account_scope TEXT NOT NULL,
    operation TEXT NOT NULL,
    unit_type TEXT NOT NULL,
    units INTEGER NOT NULL,
    estimated INTEGER NOT NULL,
    reservation_key TEXT,
    run_id TEXT,
    status TEXT NOT NULL,
    estimated_units INTEGER,
    actual_units INTEGER,
    policy_revision INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT
  );
  CREATE TABLE jobs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    dedupe_key TEXT NOT NULL,
    state TEXT NOT NULL,
    available_at TEXT NOT NULL,
    lease_owner TEXT,
    lease_until TEXT,
    attempts INTEGER NOT NULL,
    last_error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    lease_token TEXT
  );
  CREATE TABLE runs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    status TEXT NOT NULL,
    instruction TEXT,
    track_ids_json TEXT NOT NULL,
    budget_json TEXT NOT NULL,
    plan_json TEXT NOT NULL,
    status_detail TEXT,
    pause_requested INTEGER NOT NULL,
    cancel_requested INTEGER NOT NULL,
    started_at TEXT,
    finished_at TEXT,
    result_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE run_jobs (
    run_id TEXT NOT NULL,
    job_id TEXT NOT NULL,
    PRIMARY KEY (run_id, job_id)
  );
  CREATE TABLE run_steps (
    run_id TEXT NOT NULL,
    step_key TEXT NOT NULL,
    status TEXT NOT NULL,
    step_name TEXT NOT NULL,
    duration_ms INTEGER NOT NULL,
    checkpoint_json TEXT NOT NULL,
    input_json TEXT NOT NULL,
    output_json TEXT NOT NULL,
    artifact_refs_json TEXT NOT NULL,
    error TEXT,
    attempt INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (run_id, step_key)
  );
  CREATE TABLE outbox (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    type TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE worker_leases (
    id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL UNIQUE,
    token TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
`;

export async function createLegacy2BFixture(): Promise<Legacy2AFixture> {
  const fixture = await createLegacy2AFixture();
  fixture.db.exec(LEGACY_2B_SCHEMA);
  return fixture;
}

export type Legacy2BSeed = {
  workspaceId: string;
  profileId: string;
  factId: string;
  trackId: string;
  evidenceItemId: string;
};

export function insertLegacy2BSeed(db: Database.Database, input: Legacy2BSeed): void {
  const {
    workspaceId,
    profileId,
    factId,
    trackId,
    evidenceItemId,
  } = input;
  const at = "2026-02-02T09:00:00.000Z";
  const evidenceFileId = "legacy-2b-evidence-file";
  const opportunityId = "legacy-2b-opportunity";
  const jobId = "legacy-2b-job";
  const runId = "legacy-2b-run";
  const rootPacketId = "legacy-2b-packet-root";
  const childPacketId = "legacy-2b-packet-child";
  const documentId = "legacy-2b-document";

  db.prepare(
    `INSERT INTO evidence_files
       (id, workspace_id, box_file_id, box_version, folder_id, name, mime, size,
        checksum, indexed_at, status, last_seen_at)
     VALUES (?, ?, 'box-file-2b', '1', 'box-folder-2b', 'synthetic-2b.pdf',
             'application/pdf', '2048', 'sha256-2b', ?, 'indexed', ?)`,
  ).run(evidenceFileId, workspaceId, at, at);

  db.prepare(
    `INSERT INTO evidence_items
       (id, evidence_file_id, type, text, source_location_json, confidence, status,
        content_hash)
     VALUES (?, ?, 'portfolio', 'Synthetic batch 2B evidence item.',
             '{"page":1}', '0.95', 'active', 'sha256-evidence-2b')`,
  ).run(evidenceItemId, evidenceFileId);

  db.prepare(
    `INSERT INTO fact_evidence
       (id, workspace_id, profile_fact_id, evidence_item_id, evidence_file_id,
        box_version, relationship, source_location_json, created_at)
     VALUES ('legacy-2b-fact-evidence', ?, ?, ?, ?, '1', 'supports',
             '{"page":1}', ?)`,
  ).run(workspaceId, factId, evidenceItemId, evidenceFileId, at);

  db.prepare(
    `INSERT INTO review_flags
       (id, workspace_id, entity_type, entity_id, reason, detail_json, status,
        created_at, resolved_at)
     VALUES ('legacy-2b-review-flag', ?, 'profile_fact', ?, 'Synthetic review',
             '{"note":"batch 2b"}', 'open', ?, NULL)`,
  ).run(workspaceId, factId, at);

  db.prepare(
    `INSERT INTO opportunities
       (id, workspace_id, title, url, canonical_url, external_id, provider, source,
        type, organization, description, location, work_mode, compensation_json,
        status, stage, availability, classification, priority, score, score_json,
        explanation, requirements_json, project_details_json, eligibility_json,
        submission_rules, deliverables_json, contact_json, signal_kind,
        potential_fit, next_action, published_at, deadline_at, first_seen_at,
        verified_at, created_at, updated_at, version)
     VALUES (?, ?, 'Synthetic PostgreSQL engagement', 'https://example.test/opportunity',
             'https://example.test/opportunity', 'opp-2b', 'synthetic', 'fixture',
             'project', 'Example Org', 'Synthetic opportunity for migration tests.',
             'Remote', 'remote', '[{"currency":"USD","max":1000}]', 'open', 'new',
             'unknown', 'service', 'high', 88.5, '{"fit":88.5}', 'Synthetic match',
             '["PostgreSQL"]', '{"scope":"migration"}', '{"authorized":true}',
             'Synthetic submission rule', '["report"]', '{"email":"owner@example.test"}',
             'direct_request', 1, 'review', ?, ?, ?, ?, ?, ?, 2)`,
  ).run(opportunityId, workspaceId, at, at, at, at, at, at);

  db.prepare(
    `INSERT INTO opportunity_tracks
       (opportunity_id, track_id, workspace_id, assessment_json, score, priority, updated_at)
     VALUES (?, ?, ?, '{"fit":88.5}', 88.5, 'high', ?)`,
  ).run(opportunityId, trackId, workspaceId, at);

  db.prepare(
    `INSERT INTO source_observations
       (id, workspace_id, opportunity_id, provider, source_url, canonical_url,
        application_url, external_id, excerpt, observed_at, published_at, verified_at,
        verification_status, primary_source, signal_type, direct_request)
     VALUES ('legacy-2b-observation', ?, ?, 'synthetic', 'https://example.test/observation',
             'https://example.test/observation', 'https://example.test/apply', 'obs-2b',
             'Synthetic observation', ?, ?, ?, 'verified', 1, 'direct_request', 1)`,
  ).run(workspaceId, opportunityId, at, at, at);

  db.prepare(
    `INSERT INTO business_signals
       (id, workspace_id, opportunity_id, kind, title, excerpt, source_url, observed_at,
        contact_json, service_fit_json, discovery_question, created_at)
     VALUES ('legacy-2b-signal', ?, ?, 'direct_request', 'Synthetic signal',
             'A synthetic direct request.', 'https://example.test/signal', ?,
             '{"email":"owner@example.test"}', '[{"fit":"high"}]',
             'What outcome matters most?', ?)`,
  ).run(workspaceId, opportunityId, at, at);

  db.prepare(
    `INSERT INTO jobs
       (id, workspace_id, kind, payload_json, dedupe_key, state, available_at,
        lease_owner, lease_until, attempts, last_error, created_at, updated_at, lease_token)
     VALUES (?, ?, 'discovery', '{"source":"fixture"}', 'legacy-2b-job-key', 'queued',
             ?, NULL, NULL, 0, NULL, ?, ?, NULL)`,
  ).run(jobId, workspaceId, at, at, at);

  db.prepare(
    `INSERT INTO runs
       (id, workspace_id, kind, status, instruction, track_ids_json, budget_json,
        plan_json, status_detail, pause_requested, cancel_requested, started_at,
        finished_at, result_json, created_at, updated_at)
     VALUES (?, ?, 'discovery', 'queued', 'Synthetic imported run', ?, '{}', '[]',
             NULL, 0, 0, NULL, NULL, '{}', ?, ?)`,
  ).run(runId, workspaceId, JSON.stringify([trackId]), at, at);

  db.prepare(
    `INSERT INTO run_jobs (run_id, job_id) VALUES (?, ?)`,
  ).run(runId, jobId);

  db.prepare(
    `INSERT INTO run_steps
       (run_id, step_key, status, step_name, duration_ms, checkpoint_json, input_json,
        output_json, artifact_refs_json, error, attempt, updated_at)
     VALUES (?, 'collect', 'done', 'Collect', 12, '{}', '{}', '{}', '[]', NULL, 1, ?)`,
  ).run(runId, at);

  db.prepare(
    `INSERT INTO provider_contributions
       (id, workspace_id, run_id, step_key, provider, operation, decision, reason,
        outcome, usage_unit, estimated_units, actual_units, usage_provenance, cache_hit,
        fixture, opportunity_ids_json, observation_ids_json, error_message, created_at,
        updated_at)
     VALUES ('legacy-2b-contribution', ?, ?, 'collect', 'synthetic', 'discover', 'allow',
             'fixture', 'completed', 'request', 1, 1, 'fixture', 0, 1, ?, ?, NULL, ?, ?)`,
  ).run(
    workspaceId,
    runId,
    JSON.stringify([opportunityId]),
    JSON.stringify(["legacy-2b-observation"]),
    at,
    at,
  );

  db.prepare(
    `INSERT INTO packets
       (id, workspace_id, opportunity_id, version, document_types_json, selections_json,
        requirements_json, reason, facts_json, gaps_json, created_from_packet_id, created_at)
     VALUES (?, ?, ?, 1, '["proposal"]', '[]', '[]', 'Synthetic root packet',
             '[]', '[]', NULL, ?)`,
  ).run(rootPacketId, workspaceId, opportunityId, at);
  db.prepare(
    `INSERT INTO packets
       (id, workspace_id, opportunity_id, version, document_types_json, selections_json,
        requirements_json, reason, facts_json, gaps_json, created_from_packet_id, created_at)
     VALUES (?, ?, ?, 2, '["proposal"]', '[]', '[]', 'Synthetic child packet',
             '[]', '[]', ?, ?)`,
  ).run(childPacketId, workspaceId, opportunityId, rootPacketId, at);

  db.prepare(
    `INSERT INTO generated_documents
       (id, workspace_id, opportunity_id, packet_id, type, template_version, revision,
        content, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'proposal', 'manual-v1', 1, 'Synthetic generated document.',
             'draft', ?, ?)`,
  ).run(documentId, workspaceId, opportunityId, childPacketId, at, at);

  db.prepare(
    `INSERT INTO generated_document_facts
       (document_id, profile_fact_id, workspace_id, evidence_file_id, box_version)
     VALUES (?, ?, ?, ?, '1')`,
  ).run(documentId, factId, workspaceId, evidenceFileId);

  db.prepare(
    `INSERT INTO document_revisions
       (id, workspace_id, document_id, version, content, status, created_at,
        prompt_version, evidence_refs_json, content_hash, review_note, reviewed_at)
     VALUES ('legacy-2b-revision', ?, ?, 1, 'Synthetic revision.', 'draft', ?, 'manual',
             '[]', 'sha256-revision-2b', 'fixture review', NULL)`,
  ).run(workspaceId, documentId, at);

  db.prepare(
    `INSERT INTO provider_policies
       (workspace_id, provider, enabled, priority, free_only, verified_free,
        connection_state, allowed_operations_json, limits_json, verified_at, expires_at,
        safety_reserve_json, policy_revision, last_checked_at, updated_at)
     VALUES (?, 'synthetic', 0, 100, 1, 0, 'disabled', '[]', '{}', NULL, NULL, '{}', 1,
             NULL, ?)`,
  ).run(workspaceId, at);

  db.prepare(
    `INSERT INTO provider_cache
       (workspace_id, provider, operation, cache_key, result_json, policy_revision,
        expires_at, created_at)
     VALUES (?, 'synthetic', 'discover', 'cache-2b', '{"cached":true}', 1, ?, ?)`,
  ).run(workspaceId, at, at);

  db.prepare(
    `INSERT INTO connector_readiness
       (workspace_id, provider, operation, state, last_probe_at, last_success_at,
        result_reference, usage_provenance, detail, updated_at)
     VALUES (?, 'synthetic', 'discover', 'disabled', NULL, NULL, NULL, 'fixture',
             'Synthetic fixture readiness.', ?)`,
  ).run(workspaceId, at);

  db.prepare(
    `INSERT INTO usage_ledger
       (id, workspace_id, provider, account_scope, operation, unit_type, units, estimated,
        reservation_key, run_id, status, estimated_units, actual_units, policy_revision,
        created_at, updated_at)
     VALUES ('legacy-2b-usage', ?, 'synthetic', 'local', 'discover', 'request', 1, 1,
             'reservation-2b', ?, 'completed', 1, 1, 1, ?, ?)`,
  ).run(workspaceId, runId, at, at);

  db.prepare(
    `INSERT INTO outbox
       (id, workspace_id, type, payload_json, status, created_at)
     VALUES ('legacy-2b-outbox', ?, 'synthetic.event', '{"fixture":true}', 'pending', ?)`,
  ).run(workspaceId, at);

  db.prepare(
    `INSERT INTO worker_leases
       (id, job_id, token, expires_at)
     VALUES ('legacy-2b-lease', ?, 'lease-token-2b', ?)`,
  ).run(jobId, at);
}
