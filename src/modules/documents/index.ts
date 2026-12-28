import crypto from "node:crypto";
import type Database from "better-sqlite3";

export interface DocumentRevision {
  id: string;
  documentId: string;
  version: number;
  content: string;
  status: string;
}

export function createRevision(sqlite: Database.Database, documentId: string, content: string): number {
  const version = (sqlite.prepare("SELECT COALESCE(MAX(version),0)+1 as v FROM document_revisions WHERE document_id=?").get(documentId) as any).v;
  sqlite.prepare("INSERT INTO document_revisions (id, document_id, version, content, status, created_at) VALUES (?,?,?,?,?,?)").run(
    crypto.randomUUID(), documentId, version, content, "draft", new Date().toISOString()
  );
  return version;
}

export function listRevisions(sqlite: Database.Database, documentId: string) {
  return sqlite.prepare("SELECT * FROM document_revisions WHERE document_id=? ORDER BY version").all(documentId);
}
