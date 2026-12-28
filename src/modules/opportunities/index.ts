import type Database from "better-sqlite3";
import crypto from "node:crypto";

export interface OpportunityInput {
  workspaceId: string;
  title: string;
  url: string;
  source: string;
  status: string;
  score?: number;
  explanation?: string;
}

export function upsertOpportunity(sqlite: Database.Database, input: OpportunityInput): string {
  const id = crypto.randomUUID();
  sqlite
    .prepare(
      `INSERT INTO opportunities (id, workspace_id, title, url, source, status, score, explanation, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, input.workspaceId, input.title, input.url, input.source, input.status, input.score ?? null, input.explanation ?? null, new Date().toISOString());
  return id;
}
