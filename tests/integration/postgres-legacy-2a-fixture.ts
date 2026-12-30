import Database from "better-sqlite3";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export type Legacy2AFixture = {
  path: string;
  db: Database.Database;
  cleanup: () => Promise<void>;
};

const LEGACY_SCHEMA = `
  CREATE TABLE workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    settings_json TEXT
  );
  CREATE TABLE owner_credentials (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    username TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE profiles (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL UNIQUE REFERENCES workspaces(id),
    display_name TEXT,
    headline TEXT,
    location TEXT,
    timezone TEXT NOT NULL,
    summary TEXT,
    ai_processing_consent INTEGER NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE profile_facts (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    type TEXT NOT NULL,
    key TEXT NOT NULL,
    value_json TEXT NOT NULL,
    source_type TEXT NOT NULL,
    evidence_item_id TEXT,
    confidence TEXT NOT NULL,
    status TEXT NOT NULL,
    confirmed_at TEXT,
    checked_at TEXT NOT NULL
  );
  CREATE TABLE onboarding_state (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id),
    current_step INTEGER NOT NULL,
    completed_steps_json TEXT NOT NULL,
    draft_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE tracks (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    type TEXT NOT NULL,
    active INTEGER NOT NULL,
    preferences_json TEXT NOT NULL,
    scoring_weights_json TEXT NOT NULL,
    search_strategy_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (profile_id, type)
  );
`;

export async function createLegacy2AFixture(): Promise<Legacy2AFixture> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pr-legacy-2a-"));
  const databasePath = path.join(directory, "legacy.sqlite");
  const db = new Database(databasePath);
  db.pragma("foreign_keys = ON");
  db.exec(LEGACY_SCHEMA);
  return {
    path: databasePath,
    db,
    cleanup: async () => {
      try {
        if (db.open) db.close();
      } catch {
        // The importer may already have released its read-only connection.
      }
      await rm(directory, { recursive: true, force: true });
    },
  };
}

export function insertLegacyWorkspace(
  db: Database.Database,
  row: { id: string; name: string; createdAt: string; settings?: unknown },
): void {
  db.prepare(
    "INSERT INTO workspaces (id, name, created_at, settings_json) VALUES (?, ?, ?, ?)",
  ).run(
    row.id,
    row.name,
    row.createdAt,
    row.settings === undefined ? null : JSON.stringify(row.settings),
  );
}

export function insertLegacyOwner(
  db: Database.Database,
  row: {
    id: string;
    workspaceId: string;
    username: string;
    passwordHash: string;
    createdAt: string;
  },
): void {
  db.prepare(
    `INSERT INTO owner_credentials
       (id, workspace_id, username, password_hash, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(row.id, row.workspaceId, row.username, row.passwordHash, row.createdAt);
}

export function insertLegacyProfile(
  db: Database.Database,
  row: {
    id: string;
    workspaceId: string;
    displayName: string | null;
    headline: string | null;
    location: string | null;
    timezone: string;
    summary: string | null;
    aiProcessingConsent: boolean;
    updatedAt: string;
  },
): void {
  db.prepare(
    `INSERT INTO profiles
       (id, workspace_id, display_name, headline, location, timezone, summary,
        ai_processing_consent, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.id,
    row.workspaceId,
    row.displayName,
    row.headline,
    row.location,
    row.timezone,
    row.summary,
    row.aiProcessingConsent ? 1 : 0,
    row.updatedAt,
  );
}

export function insertLegacyFact(
  db: Database.Database,
  row: {
    id: string;
    profileId: string;
    type: string;
    key: string;
    value: unknown;
    sourceType: string;
    evidenceItemId: string | null;
    confidence: string;
    status: "proposed" | "confirmed" | "rejected";
    confirmedAt: string | null;
    checkedAt: string;
  },
): void {
  db.prepare(
    `INSERT INTO profile_facts
       (id, profile_id, type, key, value_json, source_type, evidence_item_id,
        confidence, status, confirmed_at, checked_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.id,
    row.profileId,
    row.type,
    row.key,
    JSON.stringify(row.value),
    row.sourceType,
    row.evidenceItemId,
    row.confidence,
    row.status,
    row.confirmedAt,
    row.checkedAt,
  );
}

export function insertLegacyOnboarding(
  db: Database.Database,
  row: {
    workspaceId: string;
    currentStep: number;
    completedSteps: number[];
    draft: Record<string, unknown>;
    updatedAt: string;
  },
): void {
  db.prepare(
    `INSERT INTO onboarding_state
       (workspace_id, current_step, completed_steps_json, draft_json, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(
    row.workspaceId,
    row.currentStep,
    JSON.stringify(row.completedSteps),
    JSON.stringify(row.draft),
    row.updatedAt,
  );
}

export function insertLegacyTrack(
  db: Database.Database,
  row: {
    id: string;
    profileId: string;
    type: "career" | "client" | "project" | "growth";
    active: boolean;
    preferences: Record<string, unknown>;
    scoringWeights: Record<string, unknown>;
    searchStrategy: Record<string, unknown>;
    updatedAt: string;
  },
): void {
  db.prepare(
    `INSERT INTO tracks
       (id, profile_id, type, active, preferences_json, scoring_weights_json,
        search_strategy_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.id,
    row.profileId,
    row.type,
    row.active ? 1 : 0,
    JSON.stringify(row.preferences),
    JSON.stringify(row.scoringWeights),
    JSON.stringify(row.searchStrategy),
    row.updatedAt,
  );
}
