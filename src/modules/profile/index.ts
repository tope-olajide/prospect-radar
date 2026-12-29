import crypto from "node:crypto";
import type Database from "better-sqlite3";

export interface ProfileFactInput {
  profileId: string;
  type: string;
  key: string;
  value: unknown;
  sourceType: string;
  evidenceItemId?: string;
  confidence: number;
  status: "proposed" | "confirmed" | "rejected";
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


export function listProfileFacts(sqlite: Database.Database, profileId: string) {
  return sqlite.prepare("SELECT * FROM profile_facts WHERE profile_id = ? ORDER BY checked_at DESC").all(profileId);
}

export function confirmFact(sqlite: Database.Database, id: string, editedValue?: unknown): void {
  const now = new Date().toISOString();
  if (editedValue !== undefined) {
    sqlite.prepare("UPDATE profile_facts SET status='confirmed', value_json=?, confirmed_at=?, checked_at=? WHERE id=?").run(JSON.stringify(editedValue), now, now, id);
  } else {
    sqlite.prepare("UPDATE profile_facts SET status='confirmed', confirmed_at=?, checked_at=? WHERE id=?").run(now, now, id);
  }
}

export function listProposedFacts(sqlite: Database.Database, profileId: string) {
  return sqlite.prepare("SELECT * FROM profile_facts WHERE profile_id = ? AND status='proposed'").all(profileId);
}
