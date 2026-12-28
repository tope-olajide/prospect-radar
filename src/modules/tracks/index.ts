import type Database from "better-sqlite3";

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
