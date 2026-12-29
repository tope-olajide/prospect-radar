import type Database from "better-sqlite3";
import crypto from "node:crypto";

export function upsertEvidenceFile(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    boxFileId: string;
    boxVersion: string;
    folderId: string;
    name: string;
    mime: string;
    size: number;
    checksum?: string;
    status?: string;
  },
): string {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  sqlite
    .prepare(
      `INSERT INTO evidence_files (id, workspace_id, box_file_id, box_version, folder_id, name, mime, size, checksum, status, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id, box_file_id, box_version) DO UPDATE SET last_seen_at=excluded.last_seen_at, status=excluded.status`,
    )
    .run(
      id,
      input.workspaceId,
      input.boxFileId,
      input.boxVersion,
      input.folderId,
      input.name,
      input.mime,
      String(input.size),
      input.checksum ?? null,
      input.status ?? "indexed",
      now,
    );
  const row = sqlite.prepare("SELECT id FROM evidence_files WHERE workspace_id=? AND box_file_id=? AND box_version=?").get(input.workspaceId, input.boxFileId, input.boxVersion) as any;
  return row.id;
}

export function addEvidenceItem(
  sqlite: Database.Database,
  input: { evidenceFileId: string; type: string; text: string; sourceLocation: unknown; confidence: number; status?: string; contentHash: string },
): string {
  const id = crypto.randomUUID();
  sqlite
    .prepare(
      `INSERT INTO evidence_items (id, evidence_file_id, type, text, source_location_json, confidence, status, content_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.evidenceFileId,
      input.type,
      input.text,
      JSON.stringify(input.sourceLocation),
      String(input.confidence),
      input.status ?? "active",
      input.contentHash,
    );
  return id;
}

export function listEvidenceItems(sqlite: Database.Database, evidenceFileId: string) {
  return sqlite.prepare("SELECT * FROM evidence_items WHERE evidence_file_id = ?").all(evidenceFileId);
}

export function removeEvidenceEntry(sqlite: Database.Database, evidenceItemId: string, workspaceId?: string): void {
  if (workspaceId) {
    sqlite.prepare("UPDATE evidence_items SET status = 'removed' WHERE id = ? AND evidence_file_id IN (SELECT id FROM evidence_files WHERE workspace_id = ?)").run(evidenceItemId, workspaceId);
  } else {
    sqlite.prepare("UPDATE evidence_items SET status = 'removed' WHERE id = ?").run(evidenceItemId);
  }
}

export function searchEvidence(sqlite: Database.Database, workspaceId: string, query: string) {
  const rows = sqlite
    .prepare(
      `SELECT ei.* FROM evidence_items ei
       JOIN evidence_files ef ON ef.id = ei.evidence_file_id
       WHERE ef.workspace_id = ? AND ei.status = 'active' AND ei.text LIKE ?`,
    )
    .all(workspaceId, `%${query}%`);
  return rows;
}
