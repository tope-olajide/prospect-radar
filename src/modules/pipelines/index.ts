import type Database from "better-sqlite3";
import crypto from "node:crypto";

export interface StageTransition {
  from: string;
  to: string;
  requiresConfirmation: boolean;
  confirmed: boolean;
}

const VALID_STAGES = ["discovered", "contacted", "contact_confirmed", "sent", "delivered"];

export function transitionStage(sqlite: Database.Database, workspaceId: string, trackType: string, transition: StageTransition): void {
  if (transition.requiresConfirmation && !transition.confirmed) {
    throw new Error("Confirmation required for this transition");
  }
  if (VALID_STAGES.indexOf(transition.to) === -1) throw new Error("Invalid stage");
  const id = crypto.randomUUID();
  sqlite.prepare("INSERT INTO pipelines (id, workspace_id, track_type, stage, status, updated_at) VALUES (?, ?, ?, ?, 'active', ?)").run(
    id, workspaceId, trackType, transition.to, new Date().toISOString()
  );
}

export function getPipeline(sqlite: Database.Database, id: string) {
  return sqlite.prepare("SELECT * FROM pipelines WHERE id = ?").get(id) as any;
}
