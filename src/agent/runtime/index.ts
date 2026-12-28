import type Database from "better-sqlite3";
import crypto from "node:crypto";

export interface StepRecord {
  name: string;
  startedAt: string;
  durationMs: number;
  status: "completed" | "failed";
  error?: string;
  inputs: Record<string, unknown>;
  outputs: Record<string, unknown>;
}

export interface Checkpoint {
  steps: StepRecord[];
  paused: boolean;
}

export function createCheckpoint(steps: StepRecord[], paused: boolean): Checkpoint {
  return { steps, paused };
}

export function loadCheckpoint(sqlite: Database.Database, checkpointId: string): Checkpoint | null {
  const row = sqlite.prepare("SELECT steps_json, paused FROM agent_checkpoints WHERE id = ?").get(checkpointId) as any;
  if (!row) return null;
  return { steps: JSON.parse(row.steps_json), paused: row.paused === 1 };
}

export function saveCheckpoint(sqlite: Database.Database, id: string, checkpoint: Checkpoint): void {
  sqlite.prepare("INSERT INTO agent_checkpoints (id, steps_json, paused) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET steps_json=excluded.steps_json, paused=excluded.paused").run(
    id, JSON.stringify(checkpoint.steps), checkpoint.paused ? 1 : 0
  );
}

export function setPause(sqlite: Database.Database, workspaceId: string, paused: boolean): void {
  sqlite.prepare("INSERT INTO agent_controls (id, workspace_id, paused) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET paused=excluded.paused").run(
    workspaceId, workspaceId, paused ? 1 : 0
  );
}

export function isPaused(sqlite: Database.Database, workspaceId: string): boolean {
  const row = sqlite.prepare("SELECT paused FROM agent_controls WHERE workspace_id = ?").get(workspaceId) as any;
  return row?.paused === 1;
}

export function recordToolActivity(sqlite: Database.Database, input: {
  tool: string;
  durationMs: number;
  status: "completed" | "failed";
  usage?: Record<string, unknown>;
  sources?: string[];
  fileRefs?: string[];
  error?: string;
}): void {
  sqlite.prepare("INSERT INTO agent_activity (id, tool, duration_ms, status, usage, sources, file_refs, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    crypto.randomUUID(), input.tool, input.durationMs, input.status,
    input.usage ? JSON.stringify(input.usage) : null,
    input.sources ? JSON.stringify(input.sources) : null,
    input.fileRefs ? JSON.stringify(input.fileRefs) : null,
    input.error ?? null, new Date().toISOString()
  );
}
