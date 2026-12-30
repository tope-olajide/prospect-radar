import Database from "better-sqlite3";

export type SourceWorkspace2A = {
  id: string;
  name: string;
  createdAt: string;
  settings: unknown;
};

export type SourceOwner2A = {
  id: string;
  workspaceId: string;
  username: string;
  passwordHash: string;
  createdAt: string;
};

export type SourceProfile2A = {
  id: string;
  workspaceId: string;
  displayName: string | null;
  headline: string | null;
  location: string | null;
  timezone: string;
  summary: string | null;
  aiProcessingConsent: boolean;
  updatedAt: string;
};

export type SourceFact2A = {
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
};

export type SourceOnboarding2A = {
  workspaceId: string;
  currentStep: number;
  completedSteps: unknown[];
  draft: Record<string, unknown>;
  updatedAt: string;
};

export type SourceTrack2A = {
  id: string;
  profileId: string;
  type: "career" | "client" | "project" | "growth";
  active: boolean;
  preferences: Record<string, unknown>;
  scoringWeights: Record<string, unknown>;
  searchStrategy: Record<string, unknown>;
  updatedAt: string;
};

export type LegacySnapshot2A = {
  workspaces: SourceWorkspace2A[];
  owners: SourceOwner2A[];
  profiles: SourceProfile2A[];
  facts: SourceFact2A[];
  onboarding: SourceOnboarding2A[];
  tracks: SourceTrack2A[];
};

const REQUIRED_TABLES = [
  "workspaces",
  "owner_credentials",
  "profiles",
  "profile_facts",
  "onboarding_state",
  "tracks",
] as const;

const TRACK_TYPES = new Set(["career", "client", "project", "growth"]);
const FACT_STATUSES = new Set(["proposed", "confirmed", "rejected"]);

export class LegacySnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LegacySnapshotError";
  }
}

function fail(message: string): never {
  throw new LegacySnapshotError(message);
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) fail(`${label} must be a non-empty string`);
  return value;
}

function optionalString(value: unknown, label: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") fail(`${label} must be text or null`);
  return value;
}

function dateString(value: unknown, label: string): string {
  if (typeof value !== "string") fail(`${label} must be an ISO timestamp`);
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) fail(`${label} is not a valid timestamp`);
  return new Date(timestamp).toISOString();
}

function optionalDateString(value: unknown, label: string): string | null {
  if (value === null || value === undefined) return null;
  return dateString(value, label);
}

function parseJson(value: unknown, label: string): unknown {
  if (typeof value !== "string") fail(`${label} must be JSON text`);
  try {
    return JSON.parse(value);
  } catch {
    fail(`${label} contains invalid JSON`);
  }
}

function jsonObject(value: unknown, label: string): Record<string, unknown> {
  const parsed = parseJson(value, label);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    fail(`${label} must be a JSON object`);
  }
  return parsed as Record<string, unknown>;
}

function booleanFlag(value: unknown, label: string): boolean {
  if (value === 0 || value === false || value === "0") return false;
  if (value === 1 || value === true || value === "1") return true;
  fail(`${label} must be 0 or 1`);
}

function rows<T>(sqlite: Database.Database, sql: string): T[] {
  return sqlite.prepare(sql).all() as T[];
}

function hasColumn(sqlite: Database.Database, table: string, column: string): boolean {
  const columns = rows<{ name: string }>(sqlite, `PRAGMA table_info(${table})`);
  return columns.some((entry) => entry.name === column);
}

/**
 * Read and validate the source snapshot without ever opening a writable SQLite
 * connection. Any unresolved relationship or malformed row stops the import
 * before a PostgreSQL write can occur.
 */
export function readLegacySnapshot2A(sourcePath: string): LegacySnapshot2A {
  let sqlite: Database.Database;
  try {
    sqlite = new Database(sourcePath, { readonly: true, fileMustExist: true });
  } catch {
    fail("The SQLite snapshot could not be opened read-only");
  }

  try {
    sqlite.pragma("foreign_keys = ON");
    const integrity = sqlite.pragma("integrity_check") as Array<{ integrity_check?: string }>;
    if (integrity.length !== 1 || integrity[0]?.integrity_check !== "ok") {
      fail("SQLite integrity_check did not pass");
    }

    const tableNames = new Set(
      rows<{ name: string }>(sqlite, "SELECT name FROM sqlite_master WHERE type = 'table'").map(
        (row) => row.name,
      ),
    );
    for (const table of REQUIRED_TABLES) {
      if (!tableNames.has(table)) fail(`Required source table is missing: ${table}`);
    }

    const invalidRelationships = sqlite.pragma("foreign_key_check") as unknown[];
    if (invalidRelationships.length > 0) {
      fail("SQLite foreign_key_check found unresolved relationships");
    }

    const hasSettings = hasColumn(sqlite, "workspaces", "settings_json");
    const hasConsent = hasColumn(sqlite, "profiles", "ai_processing_consent");

    const workspaces = rows<{
      id: string;
      name: string;
      created_at: string;
      settings_json?: string | null;
    }>(
      sqlite,
      `SELECT id, name, created_at${hasSettings ? ", settings_json" : ", NULL AS settings_json"}
         FROM workspaces ORDER BY id`,
    ).map((row): SourceWorkspace2A => {
      const name = requireString(row.name, `workspaces.${row.id}.name`);
      if (name.trim().length < 2 || name.trim().length > 120) {
        fail(`workspaces.${row.id}.name must be 2 to 120 characters`);
      }
      return {
        id: requireString(row.id, "workspaces.id"),
        name,
        createdAt: dateString(row.created_at, `workspaces.${row.id}.created_at`),
        settings: row.settings_json == null ? null : parseJson(row.settings_json, `workspaces.${row.id}.settings_json`),
      };
    });
    if (workspaces.length === 0) fail("The snapshot contains no legacy workspaces");

    const workspaceIds = new Set(workspaces.map((workspace) => workspace.id));
    if (workspaceIds.size !== workspaces.length) fail("The snapshot contains duplicate workspace IDs");

    const owners = rows<{
      id: string;
      workspace_id: string;
      username: string;
      password_hash: string;
      created_at: string;
    }>(sqlite, "SELECT id, workspace_id, username, password_hash, created_at FROM owner_credentials ORDER BY id").map(
      (row): SourceOwner2A => {
        const workspaceId = requireString(row.workspace_id, `owner_credentials.${row.id}.workspace_id`);
        if (!workspaceIds.has(workspaceId)) fail(`owner_credentials.${row.id} references a missing workspace`);
        const username = requireString(row.username, `owner_credentials.${row.id}.username`);
        if (username !== username.trim()) fail(`owner_credentials.${row.id}.username has surrounding whitespace`);
        return {
          id: requireString(row.id, "owner_credentials.id"),
          workspaceId,
          username,
          passwordHash: requireString(row.password_hash, `owner_credentials.${row.id}.password_hash`),
          createdAt: dateString(row.created_at, `owner_credentials.${row.id}.created_at`),
        };
      },
    );
    const charsetUsernames = new Set<string>();
    for (const owner of owners) {
      const key = owner.username.toLowerCase();
      if (charsetUsernames.has(key)) fail("The snapshot contains case-insensitive username conflicts");
      charsetUsernames.add(key);
    }
    if (new Set(owners.map((owner) => owner.workspaceId)).size !== owners.length) {
      fail("The snapshot contains more than one owner for a workspace");
    }

    const profiles = rows<{
      id: string;
      workspace_id: string;
      display_name: string | null;
      headline: string | null;
      location: string | null;
      timezone: string;
      summary: string | null;
      ai_processing_consent?: unknown;
      updated_at: string;
    }>(
      sqlite,
      `SELECT id, workspace_id, display_name, headline, location, timezone, summary,
              ${hasConsent ? "ai_processing_consent" : "0 AS ai_processing_consent"}, updated_at
         FROM profiles ORDER BY id`,
    ).map((row): SourceProfile2A => {
      const workspaceId = requireString(row.workspace_id, `profiles.${row.id}.workspace_id`);
      if (!workspaceIds.has(workspaceId)) fail(`profiles.${row.id} references a missing workspace`);
      return {
        id: requireString(row.id, "profiles.id"),
        workspaceId,
        displayName: optionalString(row.display_name, `profiles.${row.id}.display_name`),
        headline: optionalString(row.headline, `profiles.${row.id}.headline`),
        location: optionalString(row.location, `profiles.${row.id}.location`),
        timezone: requireString(row.timezone, `profiles.${row.id}.timezone`),
        summary: optionalString(row.summary, `profiles.${row.id}.summary`),
        aiProcessingConsent: booleanFlag(row.ai_processing_consent, `profiles.${row.id}.ai_processing_consent`),
        updatedAt: dateString(row.updated_at, `profiles.${row.id}.updated_at`),
      };
    });
    if (new Set(profiles.map((profile) => profile.workspaceId)).size !== profiles.length) {
      fail("The snapshot contains more than one profile for a workspace");
    }
    const profileIds = new Set(profiles.map((profile) => profile.id));

    const facts = rows<{
      id: string;
      profile_id: string;
      type: string;
      key: string;
      value_json: string;
      source_type: string;
      evidence_item_id: string | null;
      confidence: string;
      status: string;
      confirmed_at: string | null;
      checked_at: string;
    }>(
      sqlite,
      `SELECT id, profile_id, type, key, value_json, source_type, evidence_item_id,
              confidence, status, confirmed_at, checked_at
         FROM profile_facts ORDER BY id`,
    ).map((row): SourceFact2A => {
      const profileId = requireString(row.profile_id, `profile_facts.${row.id}.profile_id`);
      if (!profileIds.has(profileId)) fail(`profile_facts.${row.id} references a missing profile`);
      if (!FACT_STATUSES.has(row.status)) fail(`profile_facts.${row.id}.status is not supported`);
      return {
        id: requireString(row.id, "profile_facts.id"),
        profileId,
        type: requireString(row.type, `profile_facts.${row.id}.type`),
        key: requireString(row.key, `profile_facts.${row.id}.key`),
        value: parseJson(row.value_json, `profile_facts.${row.id}.value_json`),
        sourceType: requireString(row.source_type, `profile_facts.${row.id}.source_type`),
        evidenceItemId: optionalString(row.evidence_item_id, `profile_facts.${row.id}.evidence_item_id`),
        confidence: requireString(row.confidence, `profile_facts.${row.id}.confidence`),
        status: row.status as SourceFact2A["status"],
        confirmedAt: optionalDateString(row.confirmed_at, `profile_facts.${row.id}.confirmed_at`),
        checkedAt: dateString(row.checked_at, `profile_facts.${row.id}.checked_at`),
      };
    });

    const onboarding = rows<{
      workspace_id: string;
      current_step: number;
      completed_steps_json: string;
      draft_json: string;
      updated_at: string;
    }>(
      sqlite,
      "SELECT workspace_id, current_step, completed_steps_json, draft_json, updated_at FROM onboarding_state ORDER BY workspace_id",
    ).map((row): SourceOnboarding2A => {
      const workspaceId = requireString(row.workspace_id, `onboarding_state.${row.workspace_id}.workspace_id`);
      if (!workspaceIds.has(workspaceId)) fail(`onboarding_state.${workspaceId} references a missing workspace`);
      if (!Number.isInteger(row.current_step) || row.current_step < 1 || row.current_step > 4) {
        fail(`onboarding_state.${workspaceId}.current_step must be between 1 and 4`);
      }
      const completed = parseJson(row.completed_steps_json, `onboarding_state.${workspaceId}.completed_steps_json`);
      if (!Array.isArray(completed)) fail(`onboarding_state.${workspaceId}.completed_steps_json must be an array`);
      return {
        workspaceId,
        currentStep: row.current_step,
        completedSteps: completed,
        draft: jsonObject(row.draft_json, `onboarding_state.${workspaceId}.draft_json`),
        updatedAt: dateString(row.updated_at, `onboarding_state.${workspaceId}.updated_at`),
      };
    });

    const tracks = rows<{
      id: string;
      profile_id: string;
      type: string;
      active: string;
      preferences_json: string;
      scoring_weights_json: string;
      search_strategy_json: string;
      updated_at: string;
    }>(
      sqlite,
      `SELECT id, profile_id, type, active, preferences_json, scoring_weights_json,
              search_strategy_json, updated_at FROM tracks ORDER BY id`,
    ).map((row): SourceTrack2A => {
      const profileId = requireString(row.profile_id, `tracks.${row.id}.profile_id`);
      if (!profileIds.has(profileId)) fail(`tracks.${row.id} references a missing profile`);
      if (!TRACK_TYPES.has(row.type)) fail(`tracks.${row.id}.type is not supported`);
      return {
        id: requireString(row.id, "tracks.id"),
        profileId,
        type: row.type as SourceTrack2A["type"],
        active: booleanFlag(row.active, `tracks.${row.id}.active`),
        preferences: jsonObject(row.preferences_json, `tracks.${row.id}.preferences_json`),
        scoringWeights: jsonObject(row.scoring_weights_json, `tracks.${row.id}.scoring_weights_json`),
        searchStrategy: jsonObject(row.search_strategy_json, `tracks.${row.id}.search_strategy_json`),
        updatedAt: dateString(row.updated_at, `tracks.${row.id}.updated_at`),
      };
    });
    if (new Set(tracks.map((track) => `${track.profileId}:${track.type}`)).size !== tracks.length) {
      fail("The snapshot contains more than one track of the same type for a profile");
    }

    return { workspaces, owners, profiles, facts, onboarding, tracks };
  } finally {
    sqlite.close();
  }
}
