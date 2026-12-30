import type Database from "better-sqlite3";

export type TrackType = "career" | "client" | "project" | "growth";

export interface TrackDto {
  id: string;
  type: TrackType;
  active: boolean;
  preferences: Record<string, unknown>;
  scoringWeights: Record<string, number>;
  searchStrategy: Record<string, unknown>;
  updatedAt: string;
}

type TrackRow = {
  id: string;
  type: TrackType;
  active: string;
  preferences_json: string;
  scoring_weights_json: string;
  search_strategy_json: string;
  updated_at: string;
};

function parseObject(value: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function toTrackDto(row: TrackRow): TrackDto {
  return {
    id: row.id,
    type: row.type,
    active: row.active === "1",
    preferences: parseObject(row.preferences_json),
    scoringWeights: parseObject(row.scoring_weights_json) as Record<string, number>,
    searchStrategy: parseObject(row.search_strategy_json),
    updatedAt: row.updated_at,
  };
}

export interface TrackInput {
  profileId: string;
  type: "career" | "client" | "project" | "growth";
  active: boolean;
  preferences: Record<string, unknown>;
  scoringWeights?: Record<string, number>;
  searchStrategy?: Record<string, unknown>;
  activationConfirmed: boolean;
}

export function upsertTrack(sqlite: Database.Database, input: TrackInput): string {
  if (input.active && !input.activationConfirmed) {
    throw new Error("Activation confirmation required");
  }
  const id = `${input.profileId}:${input.type}`;
  const now = new Date().toISOString();
  sqlite
    .prepare(
      `INSERT INTO tracks (id, profile_id, type, active, preferences_json, scoring_weights_json, search_strategy_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET active=excluded.active, preferences_json=excluded.preferences_json,
         scoring_weights_json=excluded.scoring_weights_json, search_strategy_json=excluded.search_strategy_json, updated_at=excluded.updated_at`,
    )
    .run(
      id,
      input.profileId,
      input.type,
      input.active ? "1" : "0",
      JSON.stringify(input.preferences),
      JSON.stringify(input.scoringWeights ?? {}),
      JSON.stringify(input.searchStrategy ?? {}),
      now,
    );
  return id;
}

export function listActiveTracks(sqlite: Database.Database, profileId: string) {
  return sqlite.prepare("SELECT * FROM tracks WHERE profile_id = ? AND active = '1'").all(profileId);
}

export function listTracksForWorkspace(sqlite: Database.Database, workspaceId: string): TrackDto[] {
  const rows = sqlite
    .prepare(
      `SELECT t.id, t.type, t.active, t.preferences_json, t.scoring_weights_json,
              t.search_strategy_json, t.updated_at
       FROM tracks t JOIN profiles p ON p.id = t.profile_id
       WHERE p.workspace_id = ? ORDER BY t.type`,
    )
    .all(workspaceId) as TrackRow[];
  return rows.map(toTrackDto);
}

export function getTrack(sqlite: Database.Database, workspaceId: string, type: TrackType): TrackDto | null {
  const row = sqlite
    .prepare(
      `SELECT t.id, t.type, t.active, t.preferences_json, t.scoring_weights_json,
              t.search_strategy_json, t.updated_at
       FROM tracks t JOIN profiles p ON p.id = t.profile_id
       WHERE p.workspace_id = ? AND t.type = ?`,
    )
    .get(workspaceId, type) as TrackRow | undefined;
  return row ? toTrackDto(row) : null;
}
