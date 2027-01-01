import crypto from "node:crypto";
import type { Pool } from "pg";
import {
  withPostgresTransaction,
  type PostgresTenantContext,
} from "@/db/postgres/pool";

export type WorkspaceOverviewCounts = {
  opportunities: number;
  strongMatches: number;
  savedToPipeline: number;
  evidenceFiles: number;
  confirmedFacts: number;
  pendingDocuments: number;
  openFlags: number;
  queuedJobs: number;
  unreadNotifications: number;
  activeTracks: number;
};

export type WorkspaceOverviewOpportunity = {
  id: string;
  title: string;
  organization: string | null;
  source: string;
  stage: string;
  potentialFit: boolean;
  score: number | null;
  nextAction: string | null;
  deadlineAt: string | null;
  updatedAt: string;
};

export type WorkspaceOpportunitySummary = WorkspaceOverviewOpportunity & {
  type: string;
  status: string;
  priority: string | null;
  location: string | null;
  workMode: string | null;
  url: string;
  sourceCount: number;
  signalCount: number;
  createdAt: string;
  explanation: string | null;
  compensation: unknown;
  pipelineStage: string | null;
};

export type WorkspaceOverviewRun = {
  id: string;
  kind: string;
  status: string;
  createdAt: string;
  finishedAt: string | null;
};

export type WorkspaceOverviewDocument = {
  id: string;
  type: string;
  status: string;
  revision: number;
  opportunityId: string | null;
  opportunityTitle: string | null;
  updatedAt: string;
};

export type WorkspaceOverview = {
  counts: WorkspaceOverviewCounts;
  opportunities: WorkspaceOpportunitySummary[];
  documents: WorkspaceOverviewDocument[];
  runs: WorkspaceOverviewRun[];
  profileScore: number;
  latestRun: WorkspaceOverviewRun | null;
};

export type WorkspaceOpportunityDetail = WorkspaceOpportunitySummary & {
  description: string | null;
  explanation: string | null;
  requirements: unknown;
  submissionRules: string | null;
  contact: unknown;
  compensation: unknown;
  projectDetails: unknown;
  eligibility: unknown;
  deliverables: unknown;
  publishedAt: string | null;
  firstSeenAt: string | null;
  nextAction: string | null;
  sources: Array<{
    id: string;
    provider: string;
    url: string;
    excerpt: string;
    verificationStatus: string;
    observedAt: string;
  }>;
  signals: Array<{
    id: string;
    kind: string;
    title: string;
    excerpt: string;
    url: string;
    observedAt: string;
  }>;
  tracks: Array<{ id: string; type: string; score: number | null; priority: string | null }>;
  documents: Array<{
    id: string;
    type: string;
    status: string;
    revision: number;
    updatedAt: string;
  }>;
};

type OverviewCountsRow = {
  opportunities: number;
  strong_matches: number;
  saved_to_pipeline: number;
  evidence_files: number;
  confirmed_facts: number;
  pending_documents: number;
  open_flags: number;
  queued_jobs: number;
  unread_notifications: number;
  active_tracks: number;
  profile_fields: number;
};

type OpportunityRow = {
  id: string;
  title: string;
  organization: string | null;
  source: string;
  type: string;
  status: string;
  stage: string;
  priority: string | null;
  potential_fit: boolean;
  score: number | null;
  next_action: string | null;
  deadline_at: Date | null;
  updated_at: Date | null;
  created_at: Date;
  location: string | null;
  work_mode: string | null;
  url: string;
  source_count: number;
  signal_count: number;
  explanation: string | null;
  compensation: unknown;
  pipeline_stage: string | null;
};

type RunRow = {
  id: string;
  kind: string;
  status: string;
  created_at: Date;
  finished_at: Date | null;
};

type DocumentRow = {
  id: string;
  type: string;
  status: string;
  revision: number;
  opportunity_id: string | null;
  opportunity_title: string | null;
  updated_at: Date;
};

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function opportunitySummary(row: OpportunityRow): WorkspaceOpportunitySummary {
  return {
    id: row.id,
    title: row.title,
    organization: row.organization,
    source: row.source,
    type: row.type,
    status: row.status,
    stage: row.stage,
    priority: row.priority,
    potentialFit: row.potential_fit,
    score: row.score,
    nextAction: row.next_action,
    deadlineAt: iso(row.deadline_at),
    updatedAt: iso(row.updated_at) ?? row.created_at.toISOString(),
    createdAt: row.created_at.toISOString(),
    location: row.location,
    workMode: row.work_mode,
    url: row.url,
    sourceCount: row.source_count,
    signalCount: row.signal_count,
    explanation: row.explanation,
    compensation: row.compensation,
    pipelineStage: row.pipeline_stage,
  };
}

export async function getWorkspaceOverview(
  pool: Pool,
  tenant: PostgresTenantContext,
): Promise<WorkspaceOverview> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const [countsResult, opportunitiesResult, documentsResult, runsResult] =
      await Promise.all([
        client.query<OverviewCountsRow>(
          `SELECT
             (SELECT count(*)::int FROM opportunities WHERE workspace_id = $1) AS opportunities,
             (SELECT count(*)::int FROM opportunities
               WHERE workspace_id = $1 AND score >= 70
                 AND status NOT IN ('archived', 'dismissed', 'closed')) AS strong_matches,
             (SELECT count(*)::int FROM pipeline_records
               WHERE workspace_id = $1) AS saved_to_pipeline,
             (SELECT count(*)::int FROM evidence_files WHERE workspace_id = $1) AS evidence_files,
             (SELECT count(*)::int FROM profile_facts
               WHERE workspace_id = $1 AND status = 'confirmed') AS confirmed_facts,
             (SELECT count(*)::int FROM generated_documents
               WHERE workspace_id = $1 AND status NOT IN ('approved', 'sent', 'archived')) AS pending_documents,
             (SELECT count(*)::int FROM review_flags
               WHERE workspace_id = $1 AND status NOT IN ('resolved', 'dismissed')) AS open_flags,
             (SELECT count(*)::int FROM jobs
               WHERE workspace_id = $1 AND state IN ('queued', 'pending')) AS queued_jobs,
             (SELECT count(*)::int FROM notification_items
               WHERE workspace_id = $1 AND status NOT IN ('dismissed', 'archived')) AS unread_notifications,
             (SELECT count(*)::int FROM tracks WHERE workspace_id = $1 AND active = true) AS active_tracks,
             COALESCE((SELECT
               (CASE WHEN coalesce(display_name, '') <> '' THEN 1 ELSE 0 END) +
               (CASE WHEN coalesce(headline, '') <> '' THEN 1 ELSE 0 END) +
               (CASE WHEN coalesce(location, '') <> '' THEN 1 ELSE 0 END) +
               (CASE WHEN coalesce(summary, '') <> '' THEN 1 ELSE 0 END)
               FROM profiles WHERE workspace_id = $1), 0)::int AS profile_fields`,
          [tenant.workspaceId],
        ),
        client.query<OpportunityRow>(
          `SELECT o.id, o.title, o.organization, o.source, o.type, o.status, o.stage,
                  o.priority, o.potential_fit, o.score, o.next_action, o.deadline_at,
                  o.updated_at, o.created_at, o.location, o.work_mode, o.url,
                  o.explanation, o.compensation_json AS compensation,
                  (SELECT r.stage FROM pipeline_records r
                    WHERE r.workspace_id = o.workspace_id AND r.opportunity_id = o.id) AS pipeline_stage,
                  (SELECT count(*)::int FROM source_observations s
                    WHERE s.workspace_id = o.workspace_id AND s.opportunity_id = o.id) AS source_count,
                  (SELECT count(*)::int FROM business_signals b
                    WHERE b.workspace_id = o.workspace_id AND b.opportunity_id = o.id) AS signal_count
             FROM opportunities o
            WHERE o.workspace_id = $1
              AND o.status NOT IN ('archived', 'dismissed', 'closed')
            ORDER BY o.potential_fit DESC, coalesce(o.score, 0) DESC,
                     coalesce(o.updated_at, o.created_at) DESC
            LIMIT 6`,
          [tenant.workspaceId],
        ),
        client.query<DocumentRow>(
          `SELECT d.id, d.type, d.status, d.revision, d.opportunity_id,
                  o.title AS opportunity_title, d.updated_at
             FROM generated_documents d
             LEFT JOIN opportunities o
               ON o.workspace_id = d.workspace_id AND o.id = d.opportunity_id
            WHERE d.workspace_id = $1
              AND d.status NOT IN ('approved', 'sent', 'archived')
            ORDER BY d.updated_at DESC
            LIMIT 5`,
          [tenant.workspaceId],
        ),
        client.query<RunRow>(
          `SELECT id, kind, status, created_at, finished_at
             FROM runs
            WHERE workspace_id = $1
            ORDER BY created_at DESC
            LIMIT 5`,
          [tenant.workspaceId],
        ),
      ]);

    const counts = countsResult.rows[0];
    const runs = runsResult.rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      status: row.status,
      createdAt: row.created_at.toISOString(),
      finishedAt: iso(row.finished_at),
    }));
    const totalProfileFields = 4 + Math.min(4, counts.active_tracks);
    const profileScore =
      totalProfileFields > 0
        ? Math.min(
            100,
            Math.round(
              ((counts.profile_fields + Math.min(4, counts.active_tracks)) /
                totalProfileFields) *
                100,
            ),
          )
        : 0;

    return {
      counts: {
        opportunities: counts.opportunities,
        strongMatches: counts.strong_matches,
        savedToPipeline: counts.saved_to_pipeline,
        evidenceFiles: counts.evidence_files,
        confirmedFacts: counts.confirmed_facts,
        pendingDocuments: counts.pending_documents,
        openFlags: counts.open_flags,
        queuedJobs: counts.queued_jobs,
        unreadNotifications: counts.unread_notifications,
        activeTracks: counts.active_tracks,
      },
      opportunities: opportunitiesResult.rows.map(opportunitySummary),
      documents: documentsResult.rows.map((row) => ({
        id: row.id,
        type: row.type,
        status: row.status,
        revision: row.revision,
        opportunityId: row.opportunity_id,
        opportunityTitle: row.opportunity_title,
        updatedAt: row.updated_at.toISOString(),
      })),
      runs,
      latestRun: runs[0] ?? null,
      profileScore,
    };
  });
}

const OPPORTUNITY_COLUMNS = `o.id, o.title, o.organization, o.source, o.type, o.status,
  o.stage, o.priority, o.potential_fit, o.score, o.next_action, o.deadline_at,
  o.updated_at, o.created_at, o.location, o.work_mode, o.url,
  o.explanation, o.compensation_json AS compensation,
  (SELECT r.stage FROM pipeline_records r
    WHERE r.workspace_id = o.workspace_id AND r.opportunity_id = o.id) AS pipeline_stage,
  (SELECT count(*)::int FROM source_observations s
    WHERE s.workspace_id = o.workspace_id AND s.opportunity_id = o.id) AS source_count,
  (SELECT count(*)::int FROM business_signals b
    WHERE b.workspace_id = o.workspace_id AND b.opportunity_id = o.id) AS signal_count`;

export async function listWorkspaceOpportunities(
  pool: Pool,
  tenant: PostgresTenantContext,
): Promise<WorkspaceOpportunitySummary[]> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<OpportunityRow>(
      `SELECT ${OPPORTUNITY_COLUMNS}
         FROM opportunities o
        WHERE o.workspace_id = $1
          AND o.status NOT IN ('archived', 'dismissed')
        ORDER BY o.potential_fit DESC, coalesce(o.score, 0) DESC,
                 coalesce(o.updated_at, o.created_at) DESC
        LIMIT 250`,
      [tenant.workspaceId],
    );
    return result.rows.map(opportunitySummary);
  });
}

const OPPORTUNITY_STAGES = new Set([
  "new",
  "review",
  "qualified",
  "saved",
  "prepared",
  "applied",
  "contacted",
  "interview",
  "proposal",
  "negotiation",
  "won",
  "lost",
  "closed",
  "archived",
  "dismissed",
]);

export async function updateWorkspaceOpportunity(
  pool: Pool,
  tenant: PostgresTenantContext,
  opportunityId: string,
  input: { stage?: string; nextAction?: string | null },
): Promise<boolean> {
  const stage = input.stage?.trim();
  if (stage && !OPPORTUNITY_STAGES.has(stage)) {
    throw new Error("Unsupported opportunity stage");
  }
  const nextAction =
    input.nextAction === undefined
      ? undefined
      : input.nextAction === null
        ? null
        : input.nextAction.trim().slice(0, 2000);
  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<{ id: string }>(
      `UPDATE opportunities
          SET stage = COALESCE($3, stage),
              next_action = CASE WHEN $4::boolean THEN $5 ELSE next_action END,
              status = CASE
                WHEN COALESCE($3, stage) IN ('archived', 'dismissed') THEN COALESCE($3, stage)
                WHEN status IN ('archived', 'dismissed') THEN 'active'
                ELSE status
              END,
              updated_at = now()
        WHERE workspace_id = $1 AND id = $2
        RETURNING id`,
      [tenant.workspaceId, opportunityId, stage ?? null, nextAction !== undefined, nextAction ?? null],
    );
    return result.rows.length > 0;
  });
}

type DocumentRowBasic = {
  id: string;
  type: string;
  status: string;
  revision: number;
  updated_at: Date;
};

export async function getWorkspaceOpportunity(
  pool: Pool,
  tenant: PostgresTenantContext,
  opportunityId: string,
): Promise<WorkspaceOpportunityDetail | null> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const [opportunityResult, sourcesResult, signalsResult, tracksResult, documentsResult] =
      await Promise.all([
        client.query<
          OpportunityRow & {
            description: string | null;
            explanation: string | null;
            requirements_json: unknown;
            submission_rules: string | null;
            contact_json: unknown;
            compensation_json: unknown;
            project_details_json: unknown;
            eligibility_json: unknown;
            deliverables_json: unknown;
            published_at: Date | null;
            first_seen_at: Date | null;
          }
        >(
          `SELECT ${OPPORTUNITY_COLUMNS},
                  o.description, o.explanation, o.requirements_json, o.submission_rules,
                  o.contact_json, o.compensation_json, o.project_details_json,
                  o.eligibility_json, o.deliverables_json, o.published_at, o.first_seen_at
             FROM opportunities o
            WHERE o.workspace_id = $1 AND o.id = $2`,
          [tenant.workspaceId, opportunityId],
        ),
        client.query<{
          id: string;
          provider: string;
          source_url: string;
          excerpt: string;
          verification_status: string;
          observed_at: Date;
        }>(
          `SELECT id, provider, source_url, excerpt, verification_status, observed_at
             FROM source_observations
            WHERE workspace_id = $1 AND opportunity_id = $2
            ORDER BY primary_source DESC, observed_at DESC
            LIMIT 20`,
          [tenant.workspaceId, opportunityId],
        ),
        client.query<{
          id: string;
          kind: string;
          title: string;
          excerpt: string;
          source_url: string;
          observed_at: Date;
        }>(
          `SELECT id, kind, title, excerpt, source_url, observed_at
             FROM business_signals
            WHERE workspace_id = $1 AND opportunity_id = $2
            ORDER BY observed_at DESC
            LIMIT 20`,
          [tenant.workspaceId, opportunityId],
        ),
        client.query<{
          id: string;
          type: string;
          score: number | null;
          priority: string | null;
        }>(
          `SELECT t.id, t.type, ot.score, ot.priority
             FROM opportunity_tracks ot
             JOIN tracks t
               ON t.workspace_id = ot.workspace_id AND t.id = ot.track_id
            WHERE ot.workspace_id = $1 AND ot.opportunity_id = $2
            ORDER BY t.type`,
          [tenant.workspaceId, opportunityId],
        ),
        client.query<DocumentRowBasic>(
          `SELECT id, type, status, revision, updated_at
             FROM generated_documents
            WHERE workspace_id = $1 AND opportunity_id = $2
            ORDER BY updated_at DESC`,
          [tenant.workspaceId, opportunityId],
        ),
      ]);

    const row = opportunityResult.rows[0];
    if (!row) return null;
    return {
      ...opportunitySummary(row),
      description: row.description,
      explanation: row.explanation,
      requirements: row.requirements_json,
      submissionRules: row.submission_rules,
      contact: row.contact_json,
      compensation: row.compensation_json,
      projectDetails: row.project_details_json,
      eligibility: row.eligibility_json,
      deliverables: row.deliverables_json,
      publishedAt: iso(row.published_at),
      firstSeenAt: iso(row.first_seen_at),
      sources: sourcesResult.rows.map((source) => ({
        id: source.id,
        provider: source.provider,
        url: source.source_url,
        excerpt: source.excerpt,
        verificationStatus: source.verification_status,
        observedAt: source.observed_at.toISOString(),
      })),
      signals: signalsResult.rows.map((signal) => ({
        id: signal.id,
        kind: signal.kind,
        title: signal.title,
        excerpt: signal.excerpt,
        url: signal.source_url,
        observedAt: signal.observed_at.toISOString(),
      })),
      tracks: tracksResult.rows.map((track) => ({
        id: track.id,
        type: track.type,
        score: track.score,
        priority: track.priority,
      })),
      documents: documentsResult.rows.map((document) => ({
        id: document.id,
        type: document.type,
        status: document.status,
        revision: document.revision,
        updatedAt: document.updated_at.toISOString(),
      })),
    };
  });
}


export type WorkspaceEvidenceFile = {
  id: string;
  name: string;
  mime: string;
  size: string;
  status: string;
  indexedAt: string | null;
  lastSeenAt: string;
  itemCount: number;
};

export type WorkspaceEvidenceFact = {
  id: string;
  type: string;
  key: string;
  value: string;
  confidence: string;
  status: string;
  sourceName: string | null;
};

export type WorkspaceEvidenceFlag = {
  id: string;
  entityType: string;
  reason: string;
  status: string;
  createdAt: string;
};

export type WorkspaceEvidence = {
  files: WorkspaceEvidenceFile[];
  facts: WorkspaceEvidenceFact[];
  flags: WorkspaceEvidenceFlag[];
};

function factValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(factValue).filter(Boolean).join(", ");
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

export async function listWorkspaceEvidence(
  pool: Pool,
  tenant: PostgresTenantContext,
): Promise<WorkspaceEvidence> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const [filesResult, factsResult, flagsResult] = await Promise.all([
      client.query<{
        id: string;
        name: string;
        mime: string;
        size: string;
        status: string;
        indexed_at: Date | null;
        last_seen_at: Date;
        item_count: number;
      }>(
        `SELECT ef.id, ef.name, ef.mime, ef.size::text, ef.status, ef.indexed_at,
                ef.last_seen_at, count(ei.id)::int AS item_count
           FROM evidence_files ef
           LEFT JOIN evidence_items ei
             ON ei.workspace_id = ef.workspace_id AND ei.evidence_file_id = ef.id
          WHERE ef.workspace_id = $1
          GROUP BY ef.id
          ORDER BY ef.last_seen_at DESC
          LIMIT 120`,
        [tenant.workspaceId],
      ),
      client.query<{
        id: string;
        type: string;
        key: string;
        value_json: unknown;
        confidence: string;
        status: string;
        name: string | null;
      }>(
        `SELECT pf.id, pf.type, pf.key, pf.value_json, pf.confidence, pf.status,
                ef.name
           FROM profile_facts pf
           LEFT JOIN evidence_items ei
             ON ei.workspace_id = pf.workspace_id AND ei.id = pf.evidence_item_id
           LEFT JOIN evidence_files ef
             ON ef.workspace_id = ei.workspace_id AND ef.id = ei.evidence_file_id
          WHERE pf.workspace_id = $1
          ORDER BY pf.checked_at DESC
          LIMIT 60`,
        [tenant.workspaceId],
      ),
      client.query<{
        id: string;
        entity_type: string;
        reason: string;
        status: string;
        created_at: Date;
      }>(
        `SELECT id, entity_type, reason, status, created_at
           FROM review_flags
          WHERE workspace_id = $1
            AND status NOT IN ('resolved', 'dismissed')
          ORDER BY created_at DESC
          LIMIT 30`,
        [tenant.workspaceId],
      ),
    ]);

    return {
      files: filesResult.rows.map((row) => ({
        id: row.id,
        name: row.name,
        mime: row.mime,
        size: row.size,
        status: row.status,
        indexedAt: iso(row.indexed_at),
        lastSeenAt: row.last_seen_at.toISOString(),
        itemCount: row.item_count,
      })),
      facts: factsResult.rows.map((row) => ({
        id: row.id,
        type: row.type,
        key: row.key,
        value: factValue(row.value_json),
        confidence: row.confidence,
        status: row.status,
        sourceName: row.name,
      })),
      flags: flagsResult.rows.map((row) => ({
        id: row.id,
        entityType: row.entity_type,
        reason: row.reason,
        status: row.status,
        createdAt: row.created_at.toISOString(),
      })),
    };
  });
}


export type WorkspaceDocumentRevision = {
  id: string;
  version: number;
  status: string;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
};

export type WorkspaceDocumentFact = {
  id: string;
  key: string;
  type: string;
};

export type WorkspaceDocument = {
  id: string;
  type: string;
  status: string;
  revision: number;
  content: string;
  opportunityId: string | null;
  opportunityTitle: string | null;
  factCount: number;
  facts: WorkspaceDocumentFact[];
  revisions: WorkspaceDocumentRevision[];
  createdAt: string;
  updatedAt: string;
};

export type WorkspaceDocumentInput = {
  documentType: string;
  opportunityId: string;
};

function documentTypeLabel(type: string): string {
  return type.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export async function listWorkspaceDocuments(
  pool: Pool,
  tenant: PostgresTenantContext,
): Promise<WorkspaceDocument[]> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<{
      id: string;
      type: string;
      status: string;
      revision: number;
      content: string;
      opportunity_id: string | null;
      opportunity_title: string | null;
      fact_count: number;
      facts: WorkspaceDocumentFact[] | null;
      revisions: WorkspaceDocumentRevision[] | null;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT d.id, d.type, d.status, d.revision, d.content, d.opportunity_id,
              o.title AS opportunity_title,
              (SELECT count(*)::int FROM generated_document_facts f
                WHERE f.workspace_id = d.workspace_id AND f.document_id = d.id) AS fact_count,
              (SELECT COALESCE(json_agg(json_build_object(
                         'id', f.id, 'key', f.key, 'type', f.type
                       ) ORDER BY f.key), '[]'::json)
                 FROM generated_document_facts link
                 JOIN profile_facts f
                   ON f.workspace_id = link.workspace_id
                  AND f.id = link.profile_fact_id
                WHERE link.workspace_id = d.workspace_id
                  AND link.document_id = d.id) AS facts,
              (SELECT COALESCE(json_agg(json_build_object(
                         'id', r.id,
                         'version', r.version,
                         'status', r.status,
                         'reviewNote', r.review_note,
                         'reviewedAt', r.reviewed_at,
                         'createdAt', r.created_at
                       ) ORDER BY r.version DESC), '[]'::json)
                 FROM document_revisions r
                WHERE r.workspace_id = d.workspace_id
                  AND r.document_id = d.id) AS revisions,
              d.created_at, d.updated_at
         FROM generated_documents d
         LEFT JOIN opportunities o
           ON o.workspace_id = d.workspace_id AND o.id = d.opportunity_id
        WHERE d.workspace_id = $1
        ORDER BY d.updated_at DESC
        LIMIT 150`,
      [tenant.workspaceId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      type: row.type,
      status: row.status,
      revision: row.revision,
      content: row.content,
      opportunityId: row.opportunity_id,
      opportunityTitle: row.opportunity_title,
      factCount: row.fact_count,
      facts: row.facts ?? [],
      revisions: (row.revisions ?? []).map((revision) => ({
        ...revision,
        reviewedAt: revision.reviewedAt
          ? new Date(revision.reviewedAt).toISOString()
          : null,
        createdAt: new Date(revision.createdAt).toISOString(),
      })),
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    }));
  });
}

export async function createWorkspaceManualDocument(
  pool: Pool,
  tenant: PostgresTenantContext,
  input: WorkspaceDocumentInput,
): Promise<WorkspaceDocument | null> {
  const documentType = input.documentType.trim();
  if (!/^[a-z][a-z0-9_-]{1,39}$/.test(documentType)) {
    throw new Error("Unsupported document type");
  }
  return withPostgresTransaction(pool, tenant, async (client) => {
    const opportunity = await client.query<{
      id: string;
      title: string;
      organization: string | null;
      next_action: string | null;
      source: string;
    }>(
      `SELECT id, title, organization, next_action, source
         FROM opportunities
        WHERE workspace_id = $1 AND id = $2`,
      [tenant.workspaceId, input.opportunityId],
    );
    const opportunityRow = opportunity.rows[0];
    if (!opportunityRow) return null;

    const facts = await client.query<{
      id: string;
      type: string;
      key: string;
      value_json: unknown;
    }>(
      `SELECT id, type, key, value_json
         FROM profile_facts
        WHERE workspace_id = $1 AND status = 'confirmed'
        ORDER BY type, key
        LIMIT 40`,
      [tenant.workspaceId],
    );
    if (facts.rows.length === 0) {
      throw new Error("Add at least one confirmed profile fact before preparing a document");
    }

    const documentId = crypto.randomUUID();
    const packetId = crypto.randomUUID();
    const now = new Date();
    const valueSummary = (value: unknown): string => {
      if (typeof value === "string") return value;
      if (typeof value === "number" || typeof value === "boolean") return String(value);
      if (Array.isArray(value)) return value.map(valueSummary).filter(Boolean).join(", ");
      try {
        return JSON.stringify(value);
      } catch {
        return "";
      }
    };
    const factLines = facts.rows.map(
      (fact) => `- ${fact.key.replaceAll("_", " ")}: ${valueSummary(fact.value_json)}`,
    );
    const content = [
      `# ${documentTypeLabel(documentType)} for ${opportunityRow.title}`,
      "",
      `Prepared for: ${opportunityRow.organization ?? "Independent"}`,
      `Source: ${opportunityRow.source}`,
      "",
      "## Confirmed evidence",
      ...factLines,
      "",
      "## Working notes",
      opportunityRow.next_action?.trim() || "Next step is not yet decided.",
      "",
      "This draft only lists evidence that has been confirmed in this workspace. Add or edit the narrative before approval.",
    ].join("\n");

    const packetVersion = await client.query<{ next_version: number }>(
      `SELECT COALESCE(max(version), 0)::int + 1 AS next_version
         FROM packets
        WHERE workspace_id = $1 AND opportunity_id = $2`,
      [tenant.workspaceId, input.opportunityId],
    );
    await client.query(
      `INSERT INTO packets
         (id, workspace_id, opportunity_id, version, document_types_json, selections_json,
          requirements_json, reason, facts_json, gaps_json, created_from_packet_id, created_at,
          legacy_record_json)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9::jsonb, '[]'::jsonb, NULL, $10, '{}'::jsonb)`,
      [
        packetId,
        tenant.workspaceId,
        input.opportunityId,
        packetVersion.rows[0]?.next_version ?? 1,
        JSON.stringify([documentType]),
        JSON.stringify(facts.rows.map((fact) => fact.id)),
        JSON.stringify([]),
        "Manual preparation from confirmed facts",
        JSON.stringify(facts.rows.map((fact) => ({ id: fact.id, key: fact.key, type: fact.type }))),
        now,
      ],
    );
    await client.query(
      `INSERT INTO generated_documents
         (id, workspace_id, opportunity_id, packet_id, type, template_version, revision,
          content, status, created_at, updated_at, legacy_record_json)
       VALUES ($1, $2, $3, $4, $5, 'manual-1', 1, $6, 'draft', $7, $7, '{}'::jsonb)`,
      [documentId, tenant.workspaceId, input.opportunityId, packetId, documentType, content, now],
    );
    const revisionId = crypto.randomUUID();
    await client.query(
      `INSERT INTO document_revisions
         (id, workspace_id, document_id, version, content, status, created_at,
          prompt_version, evidence_refs_json, content_hash, review_note, reviewed_at,
          legacy_record_json)
       VALUES ($1, $2, $3, 1, $4, 'draft', $5, 'manual-template', $6::jsonb, $7,
               NULL, NULL, '{}'::jsonb)`,
      [
        revisionId,
        tenant.workspaceId,
        documentId,
        content,
        now,
        JSON.stringify(facts.rows.map((fact) => fact.id)),
        crypto.createHash("sha256").update(content).digest("hex"),
      ],
    );
    for (const fact of facts.rows) {
      await client.query(
        `INSERT INTO generated_document_facts (document_id, profile_fact_id, workspace_id, legacy_record_json)
         VALUES ($1, $2, $3, '{}'::jsonb)
         ON CONFLICT DO NOTHING`,
        [documentId, fact.id, tenant.workspaceId],
      );
    }
    return {
      id: documentId,
      type: documentType,
      status: "draft",
      revision: 1,
      content,
      opportunityId: opportunityRow.id,
      opportunityTitle: opportunityRow.title,
      factCount: facts.rows.length,
      facts: facts.rows.map((fact) => ({
        id: fact.id,
        key: fact.key,
        type: fact.type,
      })),
      revisions: [
        {
          id: revisionId,
          version: 1,
          status: "draft",
          reviewNote: null,
          reviewedAt: null,
          createdAt: now.toISOString(),
        },
      ],
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
  });
}

export async function saveWorkspaceDocument(
  pool: Pool,
  tenant: PostgresTenantContext,
  documentId: string,
  content: string,
): Promise<{ revision: number; status: string } | null> {
  const nextContent = content.trim();
  if (!nextContent) throw new Error("Document content cannot be empty");
  if (nextContent.length > 200_000) throw new Error("Document content is too long");
  return withPostgresTransaction(pool, tenant, async (client) => {
    const existing = await client.query<{
      content: string;
      revision: number;
      status: string;
    }>(
      `SELECT content, revision, status
         FROM generated_documents
        WHERE workspace_id = $1 AND id = $2
        FOR UPDATE`,
      [tenant.workspaceId, documentId],
    );
    const current = existing.rows[0];
    if (!current) return null;
    if (current.content === nextContent) {
      return { revision: current.revision, status: current.status };
    }
    const now = new Date();
    const nextRevision = current.revision + 1;
    const hash = crypto.createHash("sha256").update(nextContent).digest("hex");
    await client.query(
      `UPDATE generated_documents
          SET content = $3, revision = $4, status = 'draft', updated_at = $5
        WHERE workspace_id = $1 AND id = $2`,
      [tenant.workspaceId, documentId, nextContent, nextRevision, now],
    );
    await client.query(
      `INSERT INTO document_revisions
         (id, workspace_id, document_id, version, content, status, created_at,
          prompt_version, evidence_refs_json, content_hash, review_note, reviewed_at,
          legacy_record_json)
       VALUES ($1, $2, $3, $4, $5, 'draft', $6, 'manual-edit', '[]'::jsonb, $7, NULL, NULL, '{}'::jsonb)`,
      [crypto.randomUUID(), tenant.workspaceId, documentId, nextRevision, nextContent, now, hash],
    );
    return { revision: nextRevision, status: "draft" };
  });
}

export class WorkspaceDocumentRevisionConflictError extends Error {
  constructor() {
    super("This document has changed since you opened it. Reload and review the latest revision.");
    this.name = "WorkspaceDocumentRevisionConflictError";
  }
}

export type WorkspaceDocumentReviewDecision = "approve" | "reject" | "request_changes";

export async function approveWorkspaceDocument(
  pool: Pool,
  tenant: PostgresTenantContext,
  documentId: string,
  expectedRevision: number,
  note: string | null,
): Promise<{ revision: number; status: string; revisionId: string } | null> {
  return reviewWorkspaceDocument(pool, tenant, documentId, expectedRevision, "approve", note);
}

export async function reviewWorkspaceDocument(
  pool: Pool,
  tenant: PostgresTenantContext,
  documentId: string,
  expectedRevision: number,
  decision: WorkspaceDocumentReviewDecision,
  note: string | null,
): Promise<{ revision: number; status: string; revisionId: string } | null> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const existing = await client.query<{
      content: string;
      revision: number;
      status: string;
    }>(
      `SELECT content, revision, status
         FROM generated_documents
        WHERE workspace_id = $1 AND id = $2
        FOR UPDATE`,
      [tenant.workspaceId, documentId],
    );
    const current = existing.rows[0];
    if (!current) return null;
    if (current.revision !== expectedRevision) {
      throw new WorkspaceDocumentRevisionConflictError();
    }
    if (!current.content.trim()) throw new Error("Document content cannot be empty");
    const now = new Date();
    const hash = crypto.createHash("sha256").update(current.content).digest("hex");

    // The revision row is the exact revision that was read. Approval is
    // recorded there, never as a copy that would create a second "version".
    const revision = await client.query<{ id: string }>(
      `SELECT id
         FROM document_revisions
        WHERE workspace_id = $1 AND document_id = $2 AND version = $3
        ORDER BY created_at DESC
        LIMIT 1
        FOR UPDATE`,
      [tenant.workspaceId, documentId, current.revision],
    );
    let revisionId = revision.rows[0]?.id;
    if (!revisionId) {
      revisionId = crypto.randomUUID();
      await client.query(
        `INSERT INTO document_revisions
           (id, workspace_id, document_id, version, content, status, created_at,
            prompt_version, evidence_refs_json, content_hash, review_note, reviewed_at,
            legacy_record_json)
         VALUES ($1, $2, $3, $4, $5, 'draft', $6, 'manual-approval', '[]'::jsonb, $7, NULL, NULL, '{}'::jsonb)`,
        [revisionId, tenant.workspaceId, documentId, current.revision, current.content, now, hash],
      );
    }
    const revisionStatus =
      decision === "approve"
        ? "approved"
        : decision === "reject"
          ? "rejected"
          : "changes_requested";
    const documentStatus =
      decision === "approve" ? "approved" : decision === "reject" ? "rejected" : "draft";
    const defaultNote =
      decision === "approve"
        ? "Approved by workspace owner"
        : decision === "reject"
          ? "Rejected by workspace owner"
          : "Changes requested by workspace owner";
    await client.query(
      `UPDATE document_revisions
          SET status = $2, review_note = $3, reviewed_at = $4
        WHERE workspace_id = $1 AND id = $5`,
      [
        tenant.workspaceId,
        revisionStatus,
        note?.trim().slice(0, 2000) || defaultNote,
        now,
        revisionId,
      ],
    );
    await client.query(
      `UPDATE generated_documents
          SET status = $3, updated_at = $4
        WHERE workspace_id = $1 AND id = $2`,
      [tenant.workspaceId, documentId, documentStatus, now],
    );
    return { revision: current.revision, status: documentStatus, revisionId };
  });
}
