import crypto from "node:crypto";
import type Database from "better-sqlite3";

export interface EvidenceFileInput {
  id?: string;
  workspaceId: string;
  boxFileId: string;
  boxVersion: string;
  folderId: string;
  name: string;
  mime: string;
  size: number;
  checksum?: string;
  status?: "indexed" | "failed";
}

export interface EvidenceItemInput {
  evidenceFileId: string;
  type: string;
  text: string;
  sourceLocation: unknown;
  confidence: number;
  status?: string;
  contentHash: string;
}

export interface EvidenceItemDto {
  id: string;
  evidenceFileId: string;
  type: string;
  text: string;
  sourceLocation: unknown;
  confidence: number;
  status: string;
}

export interface EvidenceFileDto {
  id: string;
  boxFileId: string;
  boxVersion: string;
  folderId: string;
  name: string;
  mime: string;
  size: number;
  checksum: string | null;
  indexedAt: string | null;
  status: string;
  lastSeenAt: string;
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

export function upsertEvidenceFile(
  sqlite: Database.Database,
  input: EvidenceFileInput,
): string {
  const id = input.id ?? crypto.randomUUID();
  const now = new Date().toISOString();
  const status = input.status ?? "indexed";
  sqlite
    .prepare(
      `INSERT INTO evidence_files
         (id, workspace_id, box_file_id, box_version, folder_id, name, mime, size, checksum, indexed_at, status, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id, box_file_id, box_version) DO UPDATE SET
         folder_id = excluded.folder_id,
         name = excluded.name,
         mime = excluded.mime,
         size = excluded.size,
         checksum = COALESCE(excluded.checksum, evidence_files.checksum),
         indexed_at = CASE WHEN excluded.status = 'indexed' THEN excluded.indexed_at ELSE evidence_files.indexed_at END,
         status = excluded.status,
         last_seen_at = excluded.last_seen_at`,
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
      status === "indexed" ? now : null,
      status,
      now,
    );
  const row = sqlite
    .prepare("SELECT id FROM evidence_files WHERE workspace_id = ? AND box_file_id = ? AND box_version = ?")
    .get(input.workspaceId, input.boxFileId, input.boxVersion) as { id: string };
  return row.id;
}

export function addEvidenceItem(
  sqlite: Database.Database,
  input: EvidenceItemInput,
): string {
  const id = crypto.randomUUID();
  sqlite
    .prepare(
      `INSERT INTO evidence_items
         (id, evidence_file_id, type, text, source_location_json, confidence, status, content_hash)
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

function toItemDto(row: Record<string, unknown>): EvidenceItemDto {
  return {
    id: String(row.id),
    evidenceFileId: String(row.evidence_file_id),
    type: String(row.type),
    text: String(row.text),
    sourceLocation: parseJson(String(row.source_location_json)),
    confidence: Number(row.confidence),
    status: String(row.status),
  };
}

function toFileDto(row: Record<string, unknown>): EvidenceFileDto {
  return {
    id: String(row.id),
    boxFileId: String(row.box_file_id),
    boxVersion: String(row.box_version),
    folderId: String(row.folder_id),
    name: String(row.name),
    mime: String(row.mime),
    size: Number(row.size),
    checksum: typeof row.checksum === "string" ? row.checksum : null,
    indexedAt: typeof row.indexed_at === "string" ? row.indexed_at : null,
    status: String(row.status),
    lastSeenAt: String(row.last_seen_at),
  };
}

export function listEvidenceItems(
  sqlite: Database.Database,
  evidenceFileId: string,
  workspaceId: string,
): EvidenceItemDto[] {
  const rows = sqlite
    .prepare(
      `SELECT ei.* FROM evidence_items ei
       JOIN evidence_files ef ON ef.id = ei.evidence_file_id
       WHERE ei.evidence_file_id = ? AND ef.workspace_id = ? ORDER BY ei.rowid`,
    )
    .all(evidenceFileId, workspaceId) as Record<string, unknown>[];
  return rows.map(toItemDto);
}

export function getEvidenceFile(
  sqlite: Database.Database,
  workspaceId: string,
  evidenceFileId: string,
): EvidenceFileDto | null {
  const row = sqlite
    .prepare("SELECT * FROM evidence_files WHERE id = ? AND workspace_id = ?")
    .get(evidenceFileId, workspaceId) as Record<string, unknown> | undefined;
  return row ? toFileDto(row) : null;
}

export function listEvidenceFiles(sqlite: Database.Database, workspaceId: string): EvidenceFileDto[] {
  const rows = sqlite
    .prepare(
      `SELECT * FROM evidence_files WHERE workspace_id = ? AND status != 'removed'
       ORDER BY last_seen_at DESC, name ASC`,
    )
    .all(workspaceId) as Record<string, unknown>[];
  return rows.map(toFileDto);
}

export function evidenceFileHasActiveItems(
  sqlite: Database.Database,
  evidenceFileId: string,
): boolean {
  return Boolean(
    sqlite
      .prepare("SELECT 1 FROM evidence_items WHERE evidence_file_id = ? AND status = 'active' LIMIT 1")
      .get(evidenceFileId),
  );
}

export interface EvidenceSearchCursor {
  lastSeenAt: string;
  id: string;
}

export interface EvidenceSearchOptions {
  limit?: number;
  type?: string;
  cursor?: EvidenceSearchCursor | null;
}

export interface EvidenceSearchPage {
  items: (EvidenceItemDto & { file: EvidenceFileDto })[];
  nextCursor: string | null;
}

export function encodeEvidenceCursor(cursor: EvidenceSearchCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

export function decodeEvidenceCursor(raw: string): EvidenceSearchCursor | null {
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const cursor = parsed as Partial<EvidenceSearchCursor>;
    if (
      typeof cursor.id !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(cursor.id) ||
      typeof cursor.lastSeenAt !== "string" ||
      !Number.isFinite(Date.parse(cursor.lastSeenAt))
    ) {
      return null;
    }
    return { id: cursor.id, lastSeenAt: new Date(cursor.lastSeenAt).toISOString() };
  } catch {
    return null;
  }
}

export function searchEvidencePage(
  sqlite: Database.Database,
  workspaceId: string,
  query: string,
  options: EvidenceSearchOptions = {},
): EvidenceSearchPage {
  const limit = Math.max(1, Math.min(100, options.limit ?? 50));
  const escaped = query.replace(/[\\%_]/g, (character) => `\\${character}`);
  const clauses = [
    "ef.workspace_id = ?",
    "ef.status != 'removed'",
    "ei.status = 'active'",
    "ei.text LIKE ? ESCAPE '\\'",
  ];
  const params: unknown[] = [workspaceId, `%${escaped}%`];
  if (options.type) {
    clauses.push("ei.type = ?");
    params.push(options.type);
  }
  if (options.cursor) {
    clauses.push("(ef.last_seen_at < ? OR (ef.last_seen_at = ? AND ei.id > ?))");
    params.push(
      options.cursor.lastSeenAt,
      options.cursor.lastSeenAt,
      options.cursor.id,
    );
  }
  params.push(limit + 1);
  const rows = sqlite
    .prepare(
      `SELECT ei.*, ef.id AS ef_id, ef.box_file_id, ef.box_version, ef.folder_id, ef.name, ef.mime,
              ef.size, ef.checksum, ef.indexed_at, ef.status AS ef_status, ef.last_seen_at
       FROM evidence_items ei
       JOIN evidence_files ef ON ef.id = ei.evidence_file_id
       WHERE ${clauses.join(" AND ")}
       ORDER BY ef.last_seen_at DESC, ei.id ASC LIMIT ?`,
    )
    .all(...params) as Record<string, unknown>[];
  const items = rows.slice(0, limit).map((row) => ({
    ...toItemDto(row),
    file: toFileDto({
      ...row,
      id: row.ef_id,
      status: row.ef_status,
    }),
  }));
  const last = items[items.length - 1];
  const nextCursor =
    rows.length > limit && last
      ? encodeEvidenceCursor({ id: last.id, lastSeenAt: last.file.lastSeenAt })
      : null;
  return { items, nextCursor };
}

export function searchEvidence(
  sqlite: Database.Database,
  workspaceId: string,
  query: string,
  limit = 100,
): (EvidenceItemDto & { file: EvidenceFileDto })[] {
  return searchEvidencePage(sqlite, workspaceId, query, { limit }).items;
}

/**
 * Remove extracted content while retaining a minimal tombstone for the source
 * version and for any fact lineage that references it.
 */
export function removeEvidenceFile(
  sqlite: Database.Database,
  workspaceId: string,
  evidenceFileId: string,
): boolean {
  const file = sqlite
    .prepare("SELECT id FROM evidence_files WHERE id = ? AND workspace_id = ?")
    .get(evidenceFileId, workspaceId);
  if (!file) return false;
  sqlite.transaction(() => {
    sqlite
      .prepare(
        `UPDATE evidence_items SET text = '', content_hash = '', status = 'removed'
         WHERE evidence_file_id = ?`,
      )
      .run(evidenceFileId);
    sqlite
      .prepare(
        `UPDATE evidence_files SET status = 'removed', checksum = NULL, indexed_at = NULL,
         last_seen_at = ? WHERE id = ? AND workspace_id = ?`,
      )
      .run(new Date().toISOString(), evidenceFileId, workspaceId);
  })();
  return true;
}

export function removeEvidenceEntry(
  sqlite: Database.Database,
  evidenceItemId: string,
  workspaceId: string,
): boolean {
  const result = sqlite
    .prepare(
      `UPDATE evidence_items SET text = '', content_hash = '', status = 'removed'
       WHERE id = ? AND evidence_file_id IN (SELECT id FROM evidence_files WHERE workspace_id = ?)`,
    )
    .run(evidenceItemId, workspaceId);
  return result.changes > 0;
}
