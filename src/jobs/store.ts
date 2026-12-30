import crypto from "node:crypto";
import type Database from "better-sqlite3";

export type JobState = "queued" | "running" | "completed" | "failed";

export interface DurableJob {
  id: string;
  workspaceId: string;
  kind: string;
  payload: Record<string, unknown>;
  dedupeKey: string;
  state: JobState;
  availableAt: string;
  leaseOwner: string | null;
  leaseUntil: string | null;
  leaseToken: string | null;
  attempts: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

interface JobRow {
  id: string;
  workspace_id: string;
  kind: string;
  payload_json: string;
  dedupe_key: string;
  state: JobState;
  available_at: string;
  lease_owner: string | null;
  lease_until: string | null;
  lease_token: string | null;
  attempts: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

function parsePayload(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function toJob(row: JobRow): DurableJob {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    kind: row.kind,
    payload: parsePayload(row.payload_json),
    dedupeKey: row.dedupe_key,
    state: row.state,
    availableAt: row.available_at,
    leaseOwner: row.lease_owner,
    leaseUntil: row.lease_until,
    leaseToken: row.lease_token,
    attempts: row.attempts,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function enqueueJob(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    kind: string;
    payload: Record<string, unknown>;
    dedupeKey: string;
    availableAt?: string;
  },
): { job: DurableJob; created: boolean } {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const result = sqlite
    .prepare(
      `INSERT INTO jobs (id, workspace_id, kind, payload_json, dedupe_key, state, available_at, attempts, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'queued', ?, 0, ?, ?)
       ON CONFLICT(dedupe_key) DO NOTHING`,
    )
    .run(
      id,
      input.workspaceId,
      input.kind,
      JSON.stringify(input.payload),
      input.dedupeKey,
      input.availableAt ?? now,
      now,
      now,
    );
  const created = result.changes > 0;
  if (!created) {
    sqlite
      .prepare(
        `UPDATE jobs SET state = 'queued', available_at = ?, lease_owner = NULL, lease_until = NULL,
         lease_token = NULL, last_error = NULL, updated_at = ? WHERE dedupe_key = ? AND state = 'failed'`,
      )
      .run(input.availableAt ?? now, now, input.dedupeKey);
  }
  const row = sqlite.prepare("SELECT * FROM jobs WHERE dedupe_key = ?").get(input.dedupeKey) as JobRow;
  return { job: toJob(row), created };
}

export function claimNextJob(
  sqlite: Database.Database,
  input: { workerId: string; now?: Date; leaseMs?: number },
): DurableJob | null {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const leaseUntil = new Date(now.getTime() + (input.leaseMs ?? 5 * 60_000)).toISOString();
  const token = crypto.randomUUID();
  const claim = sqlite.transaction(() => {
    const row = sqlite
      .prepare(
        `SELECT * FROM jobs
         WHERE (state = 'queued' AND available_at <= ?)
            OR (state = 'running' AND lease_until IS NOT NULL AND lease_until < ?)
         ORDER BY available_at ASC, created_at ASC LIMIT 1`,
      )
      .get(nowIso, nowIso) as JobRow | undefined;
    if (!row) return null;
    const changed = sqlite
      .prepare(
        `UPDATE jobs SET state = 'running', lease_owner = ?, lease_until = ?, lease_token = ?,
         attempts = attempts + 1, updated_at = ?
         WHERE id = ? AND state = ?`,
      )
      .run(input.workerId, leaseUntil, token, nowIso, row.id, row.state);
    if (changed.changes !== 1) return null;
    return sqlite.prepare("SELECT * FROM jobs WHERE id = ?").get(row.id) as JobRow;
  });
  const claimed = claim();
  return claimed ? toJob(claimed) : null;
}

export function completeJob(sqlite: Database.Database, id: string, leaseToken?: string | null): boolean {
  const now = new Date().toISOString();
  const result = sqlite
    .prepare(
      `UPDATE jobs SET state = 'completed', lease_owner = NULL, lease_until = NULL, lease_token = NULL,
       last_error = NULL, updated_at = ? WHERE id = ? AND (? IS NULL OR lease_token = ?)`,
    )
    .run(now, id, leaseToken ?? null, leaseToken ?? null);
  return result.changes === 1;
}

export function failJob(
  sqlite: Database.Database,
  id: string,
  error: string,
  leaseToken?: string | null,
): boolean {
  const now = new Date().toISOString();
  const result = sqlite
    .prepare(
      `UPDATE jobs SET state = 'failed', lease_owner = NULL, lease_until = NULL, lease_token = NULL,
       last_error = ?, updated_at = ? WHERE id = ? AND (? IS NULL OR lease_token = ?)`,
    )
    .run(error.slice(0, 1000), now, id, leaseToken ?? null, leaseToken ?? null);
  return result.changes === 1;
}

export function renewLease(
  sqlite: Database.Database,
  id: string,
  leaseToken: string,
  leaseMs = 5 * 60_000,
): boolean {
  const now = new Date();
  const result = sqlite
    .prepare(
      `UPDATE jobs SET lease_until = ?, updated_at = ? WHERE id = ? AND state = 'running' AND lease_token = ?`,
    )
    .run(new Date(now.getTime() + leaseMs).toISOString(), now.toISOString(), id, leaseToken);
  return result.changes === 1;
}

export function retryJob(
  sqlite: Database.Database,
  id: string,
  error: string,
  delayMs: number,
  leaseToken?: string | null,
): boolean {
  const now = new Date();
  const result = sqlite
    .prepare(
      `UPDATE jobs SET state = 'queued', available_at = ?, lease_owner = NULL, lease_until = NULL,
       lease_token = NULL, last_error = ?, updated_at = ? WHERE id = ? AND (? IS NULL OR lease_token = ?)`,
    )
    .run(
      new Date(now.getTime() + delayMs).toISOString(),
      error.slice(0, 1000),
      now.toISOString(),
      id,
      leaseToken ?? null,
      leaseToken ?? null,
    );
  return result.changes === 1;
}

export function createRun(
  sqlite: Database.Database,
  input: { workspaceId: string; kind: string; jobIds: string[] },
): string {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  sqlite.transaction(() => {
    sqlite
      .prepare(
        `INSERT INTO runs (id, workspace_id, kind, status, created_at, updated_at) VALUES (?, ?, ?, 'queued', ?, ?)`,
      )
      .run(id, input.workspaceId, input.kind, now, now);
    const insert = sqlite.prepare("INSERT OR IGNORE INTO run_jobs (run_id, job_id) VALUES (?, ?)");
    for (const jobId of input.jobIds) insert.run(id, jobId);
    refreshRunStatus(sqlite, id);
  })();
  return id;
}

export function refreshRunStatus(sqlite: Database.Database, runId: string): string | null {
  const rows = sqlite
    .prepare(
      `SELECT j.state FROM jobs j JOIN run_jobs rj ON rj.job_id = j.id WHERE rj.run_id = ?`,
    )
    .all(runId) as { state: JobState }[];
  if (rows.length === 0) return null;
  let status = "queued";
  if (rows.some((row) => row.state === "running")) status = "running";
  else if (rows.every((row) => row.state === "completed")) status = "completed";
  else if (rows.some((row) => row.state === "failed")) {
    status = rows.some((row) => row.state === "queued") ? "running" : "completed_with_errors";
  } else if (rows.some((row) => row.state === "completed")) status = "running";
  sqlite
    .prepare("UPDATE runs SET status = ?, updated_at = ? WHERE id = ?")
    .run(status, new Date().toISOString(), runId);
  return status;
}

export interface RunSummary {
  id: string;
  kind: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  total: number;
  completed: number;
  failed: number;
  queued: number;
  jobs: {
    id: string;
    state: JobState;
    attempts: number;
    lastError: string | null;
    fileId: string | null;
    fileName: string | null;
    version: string | null;
  }[];
}

export function getRun(sqlite: Database.Database, workspaceId: string, runId: string): RunSummary | null {
  const run = sqlite
    .prepare("SELECT * FROM runs WHERE id = ? AND workspace_id = ?")
    .get(runId, workspaceId) as
    | { id: string; kind: string; status: string; created_at: string; updated_at: string }
    | undefined;
  if (!run) return null;
  const rows = sqlite
    .prepare(
      `SELECT j.id, j.state, j.attempts, j.last_error, j.payload_json
       FROM jobs j JOIN run_jobs rj ON rj.job_id = j.id WHERE rj.run_id = ? ORDER BY j.created_at, j.id`,
    )
    .all(runId) as {
    id: string;
    state: JobState;
    attempts: number;
    last_error: string | null;
    payload_json: string;
  }[];
  const jobs = rows.map((row) => {
    const payload = parsePayload(row.payload_json);
    return {
      id: row.id,
      state: row.state,
      attempts: row.attempts,
      lastError: row.last_error,
      fileId: typeof payload.boxFileId === "string" ? payload.boxFileId : null,
      fileName: typeof payload.fileName === "string" ? payload.fileName : null,
      version: typeof payload.boxVersion === "string" ? payload.boxVersion : null,
    };
  });
  return {
    id: run.id,
    kind: run.kind,
    status: run.status,
    createdAt: run.created_at,
    updatedAt: run.updated_at,
    total: jobs.length,
    completed: jobs.filter((job) => job.state === "completed").length,
    failed: jobs.filter((job) => job.state === "failed").length,
    queued: jobs.filter((job) => job.state === "queued" || job.state === "running").length,
    jobs,
  };
}

export function listRuns(sqlite: Database.Database, workspaceId: string, limit = 10): RunSummary[] {
  const rows = sqlite
    .prepare("SELECT id FROM runs WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?")
    .all(workspaceId, Math.max(1, Math.min(50, limit))) as { id: string }[];
  return rows.flatMap((row) => {
    const run = getRun(sqlite, workspaceId, row.id);
    return run ? [run] : [];
  });
}

export function recordRunJobState(sqlite: Database.Database, jobId: string): void {
  const rows = sqlite
    .prepare("SELECT run_id FROM run_jobs WHERE job_id = ?")
    .all(jobId) as { run_id: string }[];
  for (const row of rows) refreshRunStatus(sqlite, row.run_id);
}
