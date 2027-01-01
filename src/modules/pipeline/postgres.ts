import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import {
  withPostgresTransaction,
  type PostgresTenantContext,
} from "@/db/postgres/pool";

import {
  PIPELINE_CLOSED_STAGES,
  isPipelineStage,
  pipelineTrackForOpportunityType,
  type PipelineRecord,
  type PipelineStageEvent,
  type PipelineTrackType,
} from "./schema";

export * from "./schema";

type RecordRow = {
  id: string;
  opportunity_id: string;
  title: string;
  organization: string | null;
  url: string;
  track_type: PipelineTrackType;
  stage: string;
  notes: string;
  next_action: string | null;
  next_action_due_at: Date | string | null;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
};

function iso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapRecord(row: RecordRow): PipelineRecord {
  return {
    id: row.id,
    opportunityId: row.opportunity_id,
    title: row.title,
    organization: row.organization,
    url: row.url,
    trackType: row.track_type,
    stage: row.stage,
    notes: row.notes,
    nextAction: row.next_action,
    nextActionDueAt: iso(row.next_action_due_at),
    version: row.version,
    createdAt: iso(row.created_at)!,
    updatedAt: iso(row.updated_at)!,
  };
}

const RECORD_SELECT = `
  SELECT r.id, r.opportunity_id, o.title, o.organization, o.url,
         r.track_type, r.stage, r.notes, r.next_action, r.next_action_due_at,
         r.version, r.created_at, r.updated_at
    FROM pipeline_records r
    JOIN opportunities o
      ON o.workspace_id = r.workspace_id AND o.id = r.opportunity_id
`;

export async function listPipelineRecords(
  pool: Pool,
  tenant: PostgresTenantContext,
  trackType?: PipelineTrackType,
): Promise<PipelineRecord[]> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = trackType
      ? await client.query<RecordRow>(
          `${RECORD_SELECT}
            WHERE r.workspace_id = $1 AND r.track_type = $2
            ORDER BY
              CASE WHEN r.stage IN ('won', 'lost', 'withdrawn') THEN 1 ELSE 0 END,
              r.updated_at DESC`,
          [tenant.workspaceId, trackType],
        )
      : await client.query<RecordRow>(
          `${RECORD_SELECT}
            WHERE r.workspace_id = $1
            ORDER BY
              CASE WHEN r.stage IN ('won', 'lost', 'withdrawn') THEN 1 ELSE 0 END,
              r.updated_at DESC`,
          [tenant.workspaceId],
        );
    return result.rows.map(mapRecord);
  });
}

export async function saveOpportunityToPipeline(
  pool: Pool,
  tenant: PostgresTenantContext,
  opportunityId: string,
): Promise<{ record: PipelineRecord; created: boolean } | null> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const opportunity = await client.query<{
      id: string;
      type: string;
      status: string;
      stage: string;
    }>(
      `SELECT id, type, status, stage
         FROM opportunities
        WHERE workspace_id = $1 AND id = $2
        FOR UPDATE`,
      [tenant.workspaceId, opportunityId],
    );
    const found = opportunity.rows[0];
    if (!found) return null;
    const trackType = pipelineTrackForOpportunityType(found.type);
    if (!trackType) {
      throw new Error(
        "This opportunity does not belong to a Career, Client or Project track.",
      );
    }

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO pipeline_records
         (id, workspace_id, opportunity_id, track_type, stage, notes, created_by_user_id)
       VALUES ($1, $2, $3, $4, 'saved', '', $5)
       ON CONFLICT (workspace_id, opportunity_id) DO NOTHING
       RETURNING id`,
      [randomUUID(), tenant.workspaceId, opportunityId, trackType, tenant.userId],
    );
    let created = inserted.rowCount === 1;
    let recordId = inserted.rows[0]?.id ?? null;

    if (!created) {
      const existing = await client.query<{ id: string; stage: string; track_type: PipelineTrackType }>(
        `SELECT id, stage, track_type
           FROM pipeline_records
          WHERE workspace_id = $1 AND opportunity_id = $2
          FOR UPDATE`,
        [tenant.workspaceId, opportunityId],
      );
      const prior = existing.rows[0];
      if (!prior) throw new Error("Unable to create the pipeline record.");
      recordId = prior.id;
      // Choosing a previously withdrawn opportunity again is an explicit
      // re-opening, recorded in the same history as every other stage change.
      if (prior.stage === "withdrawn") {
        await client.query(
          `UPDATE pipeline_records
              SET stage = 'saved', updated_at = now(), version = version + 1
            WHERE workspace_id = $1 AND id = $2`,
          [tenant.workspaceId, prior.id],
        );
        await client.query(
          `INSERT INTO pipeline_stage_events
             (id, workspace_id, pipeline_record_id, from_stage, to_stage, note, actor_user_id)
           VALUES ($1, $2, $3, 'withdrawn', 'saved', 'Re-opened from Radar', $4)`,
          [randomUUID(), tenant.workspaceId, prior.id, tenant.userId],
        );
        created = true;
      }
    }

    await client.query(
      `INSERT INTO pipeline_stage_events
         (id, workspace_id, pipeline_record_id, from_stage, to_stage, note, actor_user_id)
       SELECT $1, $2, $3, NULL, 'saved', 'Saved from Radar', $4
        WHERE NOT EXISTS (
          SELECT 1 FROM pipeline_stage_events
           WHERE workspace_id = $2 AND pipeline_record_id = $3
        )`,
      [randomUUID(), tenant.workspaceId, recordId, tenant.userId],
    );
    await client.query(
      `UPDATE opportunities
          SET status = 'open',
              stage = CASE
                WHEN status IN ('dismissed', 'archived') THEN 'saved'
                ELSE stage
              END,
              updated_at = now()
        WHERE workspace_id = $1 AND id = $2`,
      [tenant.workspaceId, opportunityId],
    );

    const result = await client.query<RecordRow>(
      `${RECORD_SELECT}
        WHERE r.workspace_id = $1
          AND r.opportunity_id = $2
        LIMIT 1`,
      [tenant.workspaceId, opportunityId],
    );
    if (!result.rows[0]) throw new Error("Unable to read the pipeline record.");
    return { record: mapRecord(result.rows[0]), created };
  });
}

export async function updatePipelineRecord(
  pool: Pool,
  tenant: PostgresTenantContext,
  opportunityId: string,
  input: {
    stage?: string;
    notes?: string;
    nextAction?: string | null;
    nextActionDueAt?: string | null;
  },
): Promise<PipelineRecord | null> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const current = await client.query<{
      id: string;
      track_type: PipelineTrackType;
      stage: string;
    }>(
      `SELECT id, track_type, stage
         FROM pipeline_records
        WHERE workspace_id = $1 AND opportunity_id = $2
        FOR UPDATE`,
      [tenant.workspaceId, opportunityId],
    );
    const prior = current.rows[0];
    if (!prior) return null;
    if (input.stage !== undefined && !isPipelineStage(prior.track_type, input.stage)) {
      throw new Error("That stage is not part of this opportunity's workflow.");
    }

    const nextStage = input.stage ?? prior.stage;
    const stageChanged = nextStage !== prior.stage;
    await client.query(
      `UPDATE pipeline_records
          SET stage = $3,
              notes = CASE WHEN $4::boolean THEN $5 ELSE notes END,
              next_action = CASE WHEN $6::boolean THEN $7 ELSE next_action END,
              next_action_due_at = CASE WHEN $8::boolean THEN $9::timestamptz ELSE next_action_due_at END,
              updated_at = now(),
              version = version + 1
        WHERE workspace_id = $1 AND id = $2`,
      [
        tenant.workspaceId,
        prior.id,
        nextStage,
        input.notes !== undefined,
        input.notes ?? "",
        input.nextAction !== undefined,
        input.nextAction?.trim() || null,
        input.nextActionDueAt !== undefined,
        input.nextActionDueAt,
      ],
    );
    if (stageChanged) {
      await client.query(
        `INSERT INTO pipeline_stage_events
           (id, workspace_id, pipeline_record_id, from_stage, to_stage, actor_user_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          randomUUID(),
          tenant.workspaceId,
          prior.id,
          prior.stage,
          nextStage,
          tenant.userId,
        ],
      );
      await client.query(
        `UPDATE opportunities
            SET stage = $3, updated_at = now()
          WHERE workspace_id = $1 AND id = $2`,
        [tenant.workspaceId, opportunityId, nextStage],
      );
    }
    const result = await client.query<RecordRow>(
      `${RECORD_SELECT}
        WHERE r.workspace_id = $1
          AND r.opportunity_id = $2
        LIMIT 1`,
      [tenant.workspaceId, opportunityId],
    );
    return result.rows[0] ? mapRecord(result.rows[0]) : null;
  });
}

export async function dismissOpportunity(
  pool: Pool,
  tenant: PostgresTenantContext,
  opportunityId: string,
): Promise<boolean> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const opportunity = await client.query<{ id: string }>(
      `SELECT id FROM opportunities
        WHERE workspace_id = $1 AND id = $2
        FOR UPDATE`,
      [tenant.workspaceId, opportunityId],
    );
    if (!opportunity.rows[0]) return false;
    await client.query(
      `UPDATE opportunities
          SET status = 'dismissed', stage = 'dismissed', updated_at = now()
        WHERE workspace_id = $1 AND id = $2`,
      [tenant.workspaceId, opportunityId],
    );
    const record = await client.query<{ id: string; stage: string }>(
      `SELECT id, stage FROM pipeline_records
        WHERE workspace_id = $1 AND opportunity_id = $2
        FOR UPDATE`,
      [tenant.workspaceId, opportunityId],
    );
    const prior = record.rows[0];
    if (prior && !PIPELINE_CLOSED_STAGES.has(prior.stage)) {
      await client.query(
        `UPDATE pipeline_records
            SET stage = 'withdrawn', updated_at = now(), version = version + 1
          WHERE workspace_id = $1 AND id = $2`,
        [tenant.workspaceId, prior.id],
      );
      await client.query(
        `INSERT INTO pipeline_stage_events
           (id, workspace_id, pipeline_record_id, from_stage, to_stage, note, actor_user_id)
         VALUES ($1, $2, $3, $4, 'withdrawn', 'Dismissed from Radar', $5)`,
        [
          randomUUID(),
          tenant.workspaceId,
          prior.id,
          prior.stage,
          tenant.userId,
        ],
      );
    }
    return true;
  });
}

export async function getPipelineRecordDetail(
  pool: Pool,
  tenant: PostgresTenantContext,
  opportunityId: string,
): Promise<{ record: PipelineRecord; events: PipelineStageEvent[] } | null> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const record = await client.query<RecordRow>(
      `${RECORD_SELECT}
        WHERE r.workspace_id = $1
          AND r.opportunity_id = $2
        LIMIT 1`,
      [tenant.workspaceId, opportunityId],
    );
    if (!record.rows[0]) return null;
    const events = await client.query<{
      id: string;
      from_stage: string | null;
      to_stage: string;
      note: string | null;
      created_at: Date | string;
    }>(
      `SELECT id, from_stage, to_stage, note, created_at
         FROM pipeline_stage_events
        WHERE workspace_id = $1 AND pipeline_record_id = $2
        ORDER BY created_at DESC, id DESC`,
      [tenant.workspaceId, record.rows[0].id],
    );
    return {
      record: mapRecord(record.rows[0]),
      events: events.rows.map((event) => ({
        id: event.id,
        fromStage: event.from_stage,
        toStage: event.to_stage,
        note: event.note,
        createdAt: iso(event.created_at)!,
      })),
    };
  });
}
