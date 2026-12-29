import type Database from "better-sqlite3";

export interface TrackInput {
  profileId: string;
  type: "career" | "client" | "project" | "growth";
  active: boolean;
  preferences?: Record<string, unknown>;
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
  const existing = sqlite.prepare("SELECT preferences_json, scoring_weights_json, search_strategy_json FROM tracks WHERE id = ?").get(id) as { preferences_json: string; scoring_weights_json: string; search_strategy_json: string } | undefined;
  const preferences = input.preferences ?? (existing ? JSON.parse(existing.preferences_json) : {});
  const scoringWeights = input.scoringWeights ?? (existing ? JSON.parse(existing.scoring_weights_json) : {});
  const searchStrategy = input.searchStrategy ?? (existing ? JSON.parse(existing.search_strategy_json) : {});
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
      JSON.stringify(preferences),
      JSON.stringify(scoringWeights),
      JSON.stringify(searchStrategy),
      now,
    );
  return id;
}

export function listActiveTracks(sqlite: Database.Database, profileId: string) {
  return sqlite.prepare("SELECT * FROM tracks WHERE profile_id = ? AND active = '1'").all(profileId);
}
