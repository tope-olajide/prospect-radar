import type Database from "better-sqlite3";
import crypto from "node:crypto";

export interface ActivityInput {
  workspaceId: string;
  type: string;
  text: string;
  sourceAttribution?: string;
}

export function recordActivity(sqlite: Database.Database, input: ActivityInput): void {
  sqlite.prepare("INSERT INTO activities (id, workspace_id, type, text, source_attribution, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    crypto.randomUUID(), input.workspaceId, input.type, input.text, input.sourceAttribution ?? null, new Date().toISOString()
  );
}

export interface FollowupInput {
  workspaceId: string;
  contact: string;
  dueAt: string;
  doNotContact?: boolean;
  suppressed?: boolean;
}

export function upsertFollowup(sqlite: Database.Database, input: FollowupInput): void {
  const id = input.contact;
  sqlite.prepare(
    `INSERT INTO followups (id, workspace_id, contact, due_at, do_not_contact, suppressed) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET due_at=excluded.due_at, do_not_contact=excluded.do_not_contact, suppressed=excluded.suppressed`,
  ).run(id, input.workspaceId, input.contact, input.dueAt, input.doNotContact ? 1 : 0, input.suppressed ? 1 : 0);
}

export function listDueFollowups(sqlite: Database.Database, workspaceId: string, nowIso: string): string[] {
  const rows = sqlite.prepare("SELECT id, contact FROM followups WHERE workspace_id = ? AND due_at <= ? AND suppressed = 0 AND do_not_contact = 0").all(workspaceId, nowIso) as any[];
  return rows.map((r) => r.id);
}
