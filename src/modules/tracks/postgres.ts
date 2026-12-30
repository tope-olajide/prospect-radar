import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import {
  withPostgresTransaction,
  type PostgresTenantContext,
} from "@/db/postgres/pool";

export type StagingTrackType = "career" | "client" | "project" | "growth";

export interface StagingTrackDto {
  id: string;
  type: StagingTrackType;
  active: boolean;
  preferences: Record<string, unknown>;
  scoringWeights: Record<string, number>;
  searchStrategy: Record<string, unknown>;
  updatedAt: string;
}

type TrackRow = {
  id: string;
  type: StagingTrackType;
  active: boolean;
  preferences_json: unknown;
  scoring_weights_json: unknown;
  search_strategy_json: unknown;
  updated_at: Date;
};

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function toTrackDto(row: TrackRow): StagingTrackDto {
  return {
    id: row.id,
    type: row.type,
    active: row.active,
    preferences: asObject(row.preferences_json),
    scoringWeights: asObject(row.scoring_weights_json) as Record<string, number>,
    searchStrategy: asObject(row.search_strategy_json),
    updatedAt: row.updated_at.toISOString(),
  };
}

const TRACK_COLUMNS = `id, type, active, preferences_json, scoring_weights_json,
  search_strategy_json, updated_at`;

export async function listStagingTracks(
  pool: Pool,
  tenant: PostgresTenantContext,
): Promise<StagingTrackDto[]> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<TrackRow>(
      `SELECT ${TRACK_COLUMNS} FROM tracks
        WHERE workspace_id = $1 ORDER BY type`,
      [tenant.workspaceId],
    );
    return result.rows.map(toTrackDto);
  });
}

export async function getStagingTrack(
  pool: Pool,
  tenant: PostgresTenantContext,
  type: StagingTrackType,
): Promise<StagingTrackDto | null> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<TrackRow>(
      `SELECT ${TRACK_COLUMNS} FROM tracks
        WHERE workspace_id = $1 AND type = $2`,
      [tenant.workspaceId, type],
    );
    return result.rows[0] ? toTrackDto(result.rows[0]) : null;
  });
}

export type UpsertStagingTrackInput = {
  type: StagingTrackType;
  active: boolean;
  preferences: Record<string, unknown>;
  scoringWeights: Record<string, number>;
  activationConfirmed: boolean;
};

export async function upsertStagingTrack(
  pool: Pool,
  tenant: PostgresTenantContext,
  input: UpsertStagingTrackInput,
): Promise<StagingTrackDto | null> {
  if (input.active && !input.activationConfirmed) {
    throw new Error("Activation confirmation required");
  }
  const { workspaceId } = tenant;

  return withPostgresTransaction(pool, tenant, async (client) => {
    const profile = await client.query<{ id: string }>(
      "SELECT id FROM profiles WHERE workspace_id = $1",
      [workspaceId],
    );
    if (!profile.rows[0]) return null;

    const existing = await client.query<{ id: string }>(
      "SELECT id FROM tracks WHERE profile_id = $1 AND type = $2",
      [profile.rows[0].id, input.type],
    );
    const trackId = existing.rows[0]?.id ?? randomUUID();
    const now = new Date();
    const saved = await client.query<TrackRow>(
      `INSERT INTO tracks
         (id, workspace_id, profile_id, type, active, preferences_json,
          scoring_weights_json, search_strategy_json, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, '{}'::jsonb, $8)
       ON CONFLICT (profile_id, type) DO UPDATE SET
         active = EXCLUDED.active,
         preferences_json = EXCLUDED.preferences_json,
         scoring_weights_json = EXCLUDED.scoring_weights_json,
         updated_at = EXCLUDED.updated_at
       RETURNING ${TRACK_COLUMNS}`,
      [
        trackId,
        workspaceId,
        profile.rows[0].id,
        input.type,
        input.active,
        JSON.stringify(input.preferences),
        JSON.stringify(input.scoringWeights),
        now,
      ],
    );
    return saved.rows[0] ? toTrackDto(saved.rows[0]) : null;
  });
}
