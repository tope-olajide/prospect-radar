import crypto from "node:crypto";
import type Database from "better-sqlite3";

export type FactStatus = "proposed" | "confirmed" | "rejected";

export interface ProfileFactInput {
  profileId: string;
  type: string;
  key: string;
  value: unknown;
  sourceType: string;
  evidenceItemId?: string;
  confidence: number;
  status: FactStatus;
}

export interface ProfileFactDto {
  id: string;
  type: string;
  key: string;
  value: unknown;
  sourceType: string;
  evidenceItemId: string | null;
  confidence: number;
  status: FactStatus;
  confirmedAt: string | null;
  checkedAt: string;
}

export interface ProfileDto {
  id: string;
  displayName: string | null;
  headline: string | null;
  location: string | null;
  timezone: string;
  summary: string | null;
  aiProcessingConsent: boolean;
  updatedAt: string;
}

type FactRow = {
  id: string;
  type: string;
  key: string;
  value_json: string;
  source_type: string;
  evidence_item_id: string | null;
  confidence: string;
  status: FactStatus;
  confirmed_at: string | null;
  checked_at: string;
};

function parseValue(valueJson: string): unknown {
  try {
    return JSON.parse(valueJson);
  } catch {
    return valueJson;
  }
}

function toFactDto(row: FactRow): ProfileFactDto {
  return {
    id: row.id,
    type: row.type,
    key: row.key,
    value: parseValue(row.value_json),
    sourceType: row.source_type,
    evidenceItemId: row.evidence_item_id,
    confidence: Number(row.confidence),
    status: row.status,
    confirmedAt: row.confirmed_at,
    checkedAt: row.checked_at,
  };
}

export function insertProfileFact(sqlite: Database.Database, fact: ProfileFactInput): string {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const confirmedAt = fact.status === "confirmed" ? now : null;
  sqlite
    .prepare(
      `INSERT INTO profile_facts (id, profile_id, type, key, value_json, source_type, evidence_item_id, confidence, status, confirmed_at, checked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      fact.profileId,
      fact.type,
      fact.key,
      JSON.stringify(fact.value),
      fact.sourceType,
      fact.evidenceItemId ?? null,
      String(fact.confidence),
      fact.status,
      confirmedAt,
      now,
    );
  return id;
}

export function listConfirmedFacts(sqlite: Database.Database, profileId: string) {
  return sqlite
    .prepare("SELECT * FROM profile_facts WHERE profile_id = ? AND status = 'confirmed'")
    .all(profileId);
}

export function rejectFact(sqlite: Database.Database, id: string): void {
  sqlite.prepare("UPDATE profile_facts SET status = 'rejected' WHERE id = ?").run(id);
}

export function getProfile(sqlite: Database.Database, workspaceId: string): ProfileDto | null {
  const row = sqlite
    .prepare(
      "SELECT id, display_name, headline, location, timezone, summary, ai_processing_consent, updated_at FROM profiles WHERE workspace_id = ?",
    )
    .get(workspaceId) as
    | {
        id: string;
        display_name: string | null;
        headline: string | null;
        location: string | null;
        timezone: string;
        summary: string | null;
        ai_processing_consent: number;
        updated_at: string;
      }
    | undefined;
  if (!row) return null;
  return {
    id: row.id,
    displayName: row.display_name,
    headline: row.headline,
    location: row.location,
    timezone: row.timezone,
    summary: row.summary,
    aiProcessingConsent: row.ai_processing_consent === 1,
    updatedAt: row.updated_at,
  };
}

export function listProfileFacts(sqlite: Database.Database, workspaceId: string): ProfileFactDto[] {
  const rows = sqlite
    .prepare(
      `SELECT f.id, f.type, f.key, f.value_json, f.source_type, f.evidence_item_id, f.confidence,
              f.status, f.confirmed_at, f.checked_at
       FROM profile_facts f JOIN profiles p ON p.id = f.profile_id
       WHERE p.workspace_id = ? ORDER BY f.checked_at DESC, f.rowid DESC`,
    )
    .all(workspaceId) as FactRow[];
  return rows.map(toFactDto);
}

export function createProfileFacts(
  sqlite: Database.Database,
  workspaceId: string,
  facts: Omit<ProfileFactInput, "profileId">[],
): ProfileFactDto[] {
  const profile = getProfile(sqlite, workspaceId);
  if (!profile) throw new Error("Profile not found");
  const tx = sqlite.transaction(() => {
    const ids = facts.map((fact) => insertProfileFact(sqlite, { ...fact, profileId: profile.id }));
    const placeholders = ids.map(() => "?").join(",");
    return sqlite
      .prepare(
        `SELECT id, type, key, value_json, source_type, evidence_item_id, confidence, status,
                confirmed_at, checked_at
         FROM profile_facts WHERE id IN (${placeholders})`,
      )
      .all(...ids) as FactRow[];
  });
  return tx().map(toFactDto);
}

export function createManualProfileFact(
  sqlite: Database.Database,
  workspaceId: string,
  input: { type: string; key: string; value: unknown },
): ProfileFactDto | null {
  const created = createProfileFacts(sqlite, workspaceId, [
    {
      ...input,
      sourceType: "manual",
      confidence: 1,
      status: "confirmed",
    },
  ]);
  return created[0] ?? null;
}

export function decideProfileFact(
  sqlite: Database.Database,
  workspaceId: string,
  factId: string,
  decision: "confirm" | "edit" | "reject",
  value?: unknown,
): ProfileFactDto | null {
  const existing = sqlite
    .prepare(
      `SELECT f.id, f.type, f.key, f.value_json, f.source_type, f.evidence_item_id, f.confidence,
              f.status, f.confirmed_at, f.checked_at
       FROM profile_facts f JOIN profiles p ON p.id = f.profile_id
       WHERE f.id = ? AND p.workspace_id = ?`,
    )
    .get(factId, workspaceId) as FactRow | undefined;
  if (!existing) return null;

  const now = new Date().toISOString();
  if (decision === "reject") {
    sqlite
      .prepare(
        `UPDATE profile_facts SET status = 'rejected', confirmed_at = NULL, checked_at = ?
         WHERE id = ? AND profile_id IN (SELECT id FROM profiles WHERE workspace_id = ?)`,
      )
      .run(now, factId, workspaceId);
  } else if (decision === "edit") {
    if (value === undefined) throw new Error("Edited value is required");
    sqlite
      .prepare(
        `UPDATE profile_facts SET value_json = ?, status = 'confirmed', confirmed_at = ?, checked_at = ?
         WHERE id = ? AND profile_id IN (SELECT id FROM profiles WHERE workspace_id = ?)`,
      )
      .run(JSON.stringify(value), now, now, factId, workspaceId);
  } else {
    sqlite
      .prepare(
        `UPDATE profile_facts SET status = 'confirmed', confirmed_at = ?, checked_at = ?
         WHERE id = ? AND profile_id IN (SELECT id FROM profiles WHERE workspace_id = ?)`,
      )
      .run(now, now, factId, workspaceId);
  }

  const updated = sqlite
    .prepare(
      `SELECT id, type, key, value_json, source_type, evidence_item_id, confidence, status,
              confirmed_at, checked_at
       FROM profile_facts WHERE id = ?`,
    )
    .get(factId) as FactRow | undefined;
  return updated ? toFactDto(updated) : null;
}

export function updateProfile(
  sqlite: Database.Database,
  workspaceId: string,
  input: {
    displayName?: string | null;
    headline?: string | null;
    location?: string | null;
    timezone?: string;
    summary?: string | null;
    aiProcessingConsent?: boolean;
  },
): ProfileDto | null {
  const existing = getProfile(sqlite, workspaceId);
  if (!existing) return null;
  sqlite
    .prepare(
      `UPDATE profiles SET display_name = ?, headline = ?, location = ?, timezone = ?, summary = ?,
       ai_processing_consent = ?, updated_at = ?
       WHERE id = ? AND workspace_id = ?`,
    )
    .run(
      input.displayName !== undefined ? input.displayName : existing.displayName,
      input.headline !== undefined ? input.headline : existing.headline,
      input.location !== undefined ? input.location : existing.location,
      input.timezone ?? existing.timezone,
      input.summary !== undefined ? input.summary : existing.summary,
      (input.aiProcessingConsent ?? existing.aiProcessingConsent) ? 1 : 0,
      new Date().toISOString(),
      existing.id,
      workspaceId,
    );
  return getProfile(sqlite, workspaceId);
}
