import type { Pool } from "pg";
import {
  withPostgresTransaction,
  type PostgresTenantContext,
} from "@/db/postgres/pool";
import type { PgQueryable } from "@/modules/profile/postgres";

export interface StagingRecordCounts {
  evidenceFiles: number;
  evidenceItems: number;
  linkedFacts: number;
  reviewFlags: number;
  opportunities: number;
  sourceObservations: number;
  businessSignals: number;
  packets: number;
  documents: number;
  revisions: number;
  jobs: number;
  runs: number;
  outbox: number;
  activeLeases: number;
  usageEntries: number;
}

export interface StagingEvidenceFileDto {
  id: string;
  name: string;
  mime: string;
  size: string;
  status: string;
  indexedAt: string | null;
  itemCount: number;
}

export interface StagingOpportunityDto {
  id: string;
  title: string;
  organization: string | null;
  source: string;
  status: string;
  stage: string;
  potentialFit: boolean;
  score: number | null;
  sourceCount: number;
  signalCount: number;
}

export interface StagingDocumentDto {
  id: string;
  type: string;
  status: string;
  revision: number;
  opportunityTitle: string | null;
  createdAt: string;
}

export interface StagingJobDto {
  id: string;
  kind: string;
  state: string;
  attempts: number;
  availableAt: string;
  leaseUntil: string | null;
  payloadSource: string | null;
}

export interface StagingRunDto {
  id: string;
  kind: string;
  status: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface StagingReviewFlagDto {
  id: string;
  entityType: string;
  entityId: string;
  reason: string;
  status: string;
  createdAt: string;
}

export interface StagingProviderPolicyDto {
  provider: string;
  enabled: boolean;
  connectionState: string;
  priority: number;
}

export interface StagingUsageSumDto {
  provider: string;
  unitType: string;
  units: number;
}

export interface StagingOutboxStateDto {
  status: string;
  count: number;
}

export interface StagingRecordOverview {
  counts: StagingRecordCounts;
  evidenceFiles: StagingEvidenceFileDto[];
  opportunities: StagingOpportunityDto[];
  documents: StagingDocumentDto[];
  jobs: StagingJobDto[];
  runs: StagingRunDto[];
  reviewFlags: StagingReviewFlagDto[];
  providerPolicies: StagingProviderPolicyDto[];
  usage: StagingUsageSumDto[];
  outboxStates: StagingOutboxStateDto[];
}

type CountRow = {
  evidence_files: number;
  evidence_items: number;
  linked_facts: number;
  review_flags: number;
  opportunities: number;
  source_observations: number;
  business_signals: number;
  packets: number;
  documents: number;
  revisions: number;
  jobs: number;
  runs: number;
  outbox: number;
  active_leases: number;
  usage_entries: number;
};

type EvidenceFileRow = {
  id: string;
  name: string;
  mime: string;
  size: string;
  status: string;
  indexed_at: Date | null;
  item_count: number;
};

type OpportunityRow = {
  id: string;
  title: string;
  organization: string | null;
  source: string;
  status: string;
  stage: string;
  potential_fit: boolean;
  score: number | null;
  source_count: number;
  signal_count: number;
};

type DocumentRow = {
  id: string;
  type: string;
  status: string;
  revision: number;
  opportunity_title: string | null;
  created_at: Date;
};

type JobRow = {
  id: string;
  kind: string;
  state: string;
  attempts: number;
  available_at: Date;
  lease_until: Date | null;
  payload_source: string | null;
};

type RunRow = {
  id: string;
  kind: string;
  status: string;
  started_at: Date | null;
  finished_at: Date | null;
};

type ReviewFlagRow = {
  id: string;
  entity_type: string;
  entity_id: string;
  reason: string;
  status: string;
  created_at: Date;
};

type ProviderPolicyRow = {
  provider: string;
  enabled: boolean;
  connection_state: string;
  priority: number;
};

type UsageRow = {
  provider: string;
  unit_type: string;
  units: number;
};

type OutboxStateRow = {
  status: string;
  count: number;
};

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

/**
 * Read-only staging inspection. Every statement is scoped to the session's
 * workspace; none of these calls claims a job, invokes a provider or changes
 * production state.
 */
export async function getStagingRecordOverview(
  pool: Pool,
  tenant: PostgresTenantContext,
): Promise<StagingRecordOverview> {
  return withPostgresTransaction(pool, tenant, (client) =>
    readStagingRecordOverview(client, tenant.workspaceId),
  );
}

async function readStagingRecordOverview(
  db: PgQueryable,
  workspaceId: string,
): Promise<StagingRecordOverview> {
  const [counts, evidenceFiles, opportunities, documents, jobs, runs, reviewFlags, providerPolicies, usage, outboxStates] =
    await Promise.all([
      db.query<CountRow>(
        `SELECT
           (SELECT count(*)::int FROM evidence_files WHERE workspace_id = $1) AS evidence_files,
           (SELECT count(*)::int FROM evidence_items WHERE workspace_id = $1) AS evidence_items,
           (SELECT count(*)::int FROM profile_facts
             WHERE workspace_id = $1 AND evidence_item_id IS NOT NULL) AS linked_facts,
           (SELECT count(*)::int FROM review_flags WHERE workspace_id = $1) AS review_flags,
           (SELECT count(*)::int FROM opportunities WHERE workspace_id = $1) AS opportunities,
           (SELECT count(*)::int FROM source_observations WHERE workspace_id = $1) AS source_observations,
           (SELECT count(*)::int FROM business_signals WHERE workspace_id = $1) AS business_signals,
           (SELECT count(*)::int FROM packets WHERE workspace_id = $1) AS packets,
           (SELECT count(*)::int FROM generated_documents WHERE workspace_id = $1) AS documents,
           (SELECT count(*)::int FROM document_revisions WHERE workspace_id = $1) AS revisions,
           (SELECT count(*)::int FROM jobs WHERE workspace_id = $1) AS jobs,
           (SELECT count(*)::int FROM runs WHERE workspace_id = $1) AS runs,
           (SELECT count(*)::int FROM outbox WHERE workspace_id = $1) AS outbox,
           (SELECT count(*)::int FROM worker_leases WHERE workspace_id = $1) AS active_leases,
           (SELECT count(*)::int FROM usage_ledger WHERE workspace_id = $1) AS usage_entries`,
        [workspaceId],
      ),
      db.query<EvidenceFileRow>(
        `SELECT ef.id, ef.name, ef.mime, ef.size::text AS size, ef.status, ef.indexed_at,
                (SELECT count(*)::int FROM evidence_items ei
                  WHERE ei.workspace_id = ef.workspace_id AND ei.evidence_file_id = ef.id)
                  AS item_count
           FROM evidence_files ef
          WHERE ef.workspace_id = $1
          ORDER BY ef.last_seen_at DESC, ef.id
          LIMIT 8`,
        [workspaceId],
      ),
      db.query<OpportunityRow>(
        `SELECT o.id, o.title, o.organization, o.source, o.status, o.stage,
                o.potential_fit, o.score,
                (SELECT count(*)::int FROM source_observations so
                  WHERE so.workspace_id = o.workspace_id AND so.opportunity_id = o.id)
                  AS source_count,
                (SELECT count(*)::int FROM business_signals bs
                  WHERE bs.workspace_id = o.workspace_id AND bs.opportunity_id = o.id)
                  AS signal_count
           FROM opportunities o
          WHERE o.workspace_id = $1
          ORDER BY o.created_at DESC, o.id
          LIMIT 8`,
        [workspaceId],
      ),
      db.query<DocumentRow>(
        `SELECT gd.id, gd.type, gd.status, gd.revision, o.title AS opportunity_title,
                gd.created_at
           FROM generated_documents gd
           LEFT JOIN opportunities o
             ON o.workspace_id = gd.workspace_id AND o.id = gd.opportunity_id
          WHERE gd.workspace_id = $1
          ORDER BY gd.created_at DESC, gd.id
          LIMIT 8`,
        [workspaceId],
      ),
      db.query<JobRow>(
        `SELECT id, kind, state, attempts, available_at, lease_until,
                payload_json->>'source' AS payload_source
           FROM jobs
          WHERE workspace_id = $1
          ORDER BY created_at DESC, id
          LIMIT 8`,
        [workspaceId],
      ),
      db.query<RunRow>(
        `SELECT id, kind, status, started_at, finished_at
           FROM runs
          WHERE workspace_id = $1
          ORDER BY created_at DESC, id
          LIMIT 5`,
        [workspaceId],
      ),
      db.query<ReviewFlagRow>(
        `SELECT id, entity_type, entity_id, reason, status, created_at
           FROM review_flags
          WHERE workspace_id = $1
          ORDER BY created_at DESC, id
          LIMIT 5`,
        [workspaceId],
      ),
      db.query<ProviderPolicyRow>(
        `SELECT provider, enabled, connection_state, priority
           FROM provider_policies
          WHERE workspace_id = $1
          ORDER BY priority, provider`,
        [workspaceId],
      ),
      db.query<UsageRow>(
        `SELECT provider, unit_type, sum(units)::int AS units
           FROM usage_ledger
          WHERE workspace_id = $1
          GROUP BY provider, unit_type
          ORDER BY provider, unit_type`,
        [workspaceId],
      ),
      db.query<OutboxStateRow>(
        `SELECT status, count(*)::int AS count
           FROM outbox
          WHERE workspace_id = $1
          GROUP BY status
          ORDER BY status`,
        [workspaceId],
      ),
    ]);

  const countRow = counts.rows[0];
  return {
    counts: {
      evidenceFiles: countRow?.evidence_files ?? 0,
      evidenceItems: countRow?.evidence_items ?? 0,
      linkedFacts: countRow?.linked_facts ?? 0,
      reviewFlags: countRow?.review_flags ?? 0,
      opportunities: countRow?.opportunities ?? 0,
      sourceObservations: countRow?.source_observations ?? 0,
      businessSignals: countRow?.business_signals ?? 0,
      packets: countRow?.packets ?? 0,
      documents: countRow?.documents ?? 0,
      revisions: countRow?.revisions ?? 0,
      jobs: countRow?.jobs ?? 0,
      runs: countRow?.runs ?? 0,
      outbox: countRow?.outbox ?? 0,
      activeLeases: countRow?.active_leases ?? 0,
      usageEntries: countRow?.usage_entries ?? 0,
    },
    evidenceFiles: evidenceFiles.rows.map((row) => ({
      id: row.id,
      name: row.name,
      mime: row.mime,
      size: row.size,
      status: row.status,
      indexedAt: iso(row.indexed_at),
      itemCount: row.item_count,
    })),
    opportunities: opportunities.rows.map((row) => ({
      id: row.id,
      title: row.title,
      organization: row.organization,
      source: row.source,
      status: row.status,
      stage: row.stage,
      potentialFit: row.potential_fit,
      score: row.score === null ? null : Number(row.score),
      sourceCount: row.source_count,
      signalCount: row.signal_count,
    })),
    documents: documents.rows.map((row) => ({
      id: row.id,
      type: row.type,
      status: row.status,
      revision: row.revision,
      opportunityTitle: row.opportunity_title,
      createdAt: row.created_at.toISOString(),
    })),
    jobs: jobs.rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      state: row.state,
      attempts: row.attempts,
      availableAt: row.available_at.toISOString(),
      leaseUntil: iso(row.lease_until),
      payloadSource: row.payload_source,
    })),
    runs: runs.rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      status: row.status,
      startedAt: iso(row.started_at),
      finishedAt: iso(row.finished_at),
    })),
    reviewFlags: reviewFlags.rows.map((row) => ({
      id: row.id,
      entityType: row.entity_type,
      entityId: row.entity_id,
      reason: row.reason,
      status: row.status,
      createdAt: row.created_at.toISOString(),
    })),
    providerPolicies: providerPolicies.rows.map((row) => ({
      provider: row.provider,
      enabled: row.enabled,
      connectionState: row.connection_state,
      priority: row.priority,
    })),
    usage: usage.rows.map((row) => ({
      provider: row.provider,
      unitType: row.unit_type,
      units: row.units,
    })),
    outboxStates: outboxStates.rows,
  };
}
