import type Database from "better-sqlite3";
import crypto from "node:crypto";

export function enqueueOutbox(sqlite: Database.Database, workspaceId: string, type: string, payload: unknown): string {
  const id = crypto.randomUUID();
  sqlite.prepare("INSERT INTO outbox (id, workspace_id, type, payload_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    id, workspaceId, type, JSON.stringify(payload), "queued", new Date().toISOString()
  );
  return id;
}

export function listOutbox(sqlite: Database.Database, status = "queued") {
  return sqlite.prepare("SELECT * FROM outbox WHERE status = ?").all(status);
}
