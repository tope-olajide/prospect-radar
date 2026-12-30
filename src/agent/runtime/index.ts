import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { enqueueJob } from "@/jobs/store";
import { buildPlan, validatePlan, TRUSTED_RUN_PERMISSIONS, type AgentPlan } from "@/agent/planner";
import { executeTool, AgentToolError, TOOL_CREDIT_COSTS } from "@/agent/tools";
import { redactAgentValue, treatInstructionsAsData } from "@/agent/policies";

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

export interface AgentRunBudget {
  maxSteps: number;
  maxMs: number;
  maxCredits: number;
  maxRetries: number;
}

export interface AgentRunView {
  id: string;
  kind: string;
  status: string;
  statusDetail: string | null;
  instruction: string | null;
  trackIds: string[];
  plan: AgentPlan;
  budget: AgentRunBudget;
  pauseRequested: boolean;
  cancelRequested: boolean;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  result: Record<string, unknown>;
  steps: AgentStepView[];
  jobId: string | null;
}

export interface AgentStepView {
  stepKey: string;
  name: string;
  status: string;
  durationMs: number;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  error: string | null;
  artifactRefs: string[];
  attempt: number;
  updatedAt: string;
}

export class AgentRunError extends Error {
  constructor(
    public readonly code:
      | "INVALID_REQUEST"
      | "RUN_NOT_FOUND"
      | "INVALID_STATE"
      | "PLAN_INVALID",
    message: string,
    public readonly status = 400,
  ) {
    super(message);
    this.name = "AgentRunError";
  }
}

function parseObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "string" || !value) return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function parseArray(value: unknown): unknown[] {
  if (typeof value !== "string" || !value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseBudget(value: unknown): AgentRunBudget {
  const input =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : parseObject(value);
  const int = (key: string, fallback: number, min: number, max: number) => {
    const current = input[key];
    return typeof current === "number" && Number.isInteger(current)
      ? Math.max(min, Math.min(max, current))
      : fallback;
  };
  return {
    maxSteps: int("maxSteps", 8, 1, 8),
    maxMs: int("maxMs", 60_000, 1_000, 300_000),
    maxCredits: int("maxCredits", 0, 0, 1000),
    maxRetries: int("maxRetries", 0, 0, 2),
  };
}

function stepKey(index: number): string {
  return `step-${index + 1}`;
}

function runSteps(sqlite: Database.Database, runId: string): AgentStepView[] {
  const rows = sqlite
    .prepare("SELECT * FROM run_steps WHERE run_id = ? ORDER BY step_key")
    .all(runId) as Array<{
    step_key: string;
    step_name: string;
    status: string;
    duration_ms: number;
    input_json: string;
    output_json: string;
    artifact_refs_json: string;
    error: string | null;
    attempt: number;
    updated_at: string;
  }>;
  return rows.map((row) => ({
    stepKey: row.step_key,
    name: row.step_name,
    status: row.status,
    durationMs: row.duration_ms,
    input: parseObject(row.input_json),
    output: parseObject(row.output_json),
    error: row.error,
    artifactRefs: parseArray(row.artifact_refs_json).filter(
      (item): item is string => typeof item === "string",
    ),
    attempt: row.attempt,
    updatedAt: row.updated_at,
  }));
}

export function getAgentRun(
  sqlite: Database.Database,
  workspaceId: string,
  runId: string,
): AgentRunView | null {
  const row = sqlite
    .prepare("SELECT * FROM runs WHERE id = ? AND workspace_id = ? AND kind = 'agent'")
    .get(runId, workspaceId) as
    | {
        id: string;
        kind: string;
        status: string;
        status_detail: string | null;
        instruction: string | null;
        track_ids_json: string;
        plan_json: string;
        budget_json: string;
        pause_requested: number;
        cancel_requested: number;
        created_at: string;
        updated_at: string;
        started_at: string | null;
        finished_at: string | null;
        result_json: string;
      }
    | undefined;
  if (!row) return null;
  const linked = sqlite
    .prepare("SELECT job_id FROM run_jobs WHERE run_id = ? ORDER BY rowid LIMIT 1")
    .get(runId) as { job_id: string } | undefined;
  const plan = parseObject(row.plan_json);
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    statusDetail: row.status_detail,
    instruction: row.instruction,
    trackIds: parseArray(row.track_ids_json).filter((item): item is string => typeof item === "string"),
    plan: {
      purpose: typeof plan.purpose === "string" ? plan.purpose : "",
      requiresApproval: plan.requiresApproval !== false,
      steps: Array.isArray(plan.steps) ? (plan.steps as AgentPlan["steps"]) : [],
    },
    budget: parseBudget(row.budget_json),
    pauseRequested: row.pause_requested === 1,
    cancelRequested: row.cancel_requested === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    result: parseObject(row.result_json),
    steps: runSteps(sqlite, runId),
    jobId: linked?.job_id ?? null,
  };
}

export function listAgentRuns(
  sqlite: Database.Database,
  workspaceId: string,
  limit = 20,
): AgentRunView[] {
  const rows = sqlite
    .prepare(
      "SELECT id FROM runs WHERE workspace_id = ? AND kind = 'agent' ORDER BY created_at DESC LIMIT ?",
    )
    .all(workspaceId, Math.max(1, Math.min(50, limit))) as { id: string }[];
  return rows.flatMap((row) => {
    const run = getAgentRun(sqlite, workspaceId, row.id);
    return run ? [run] : [];
  });
}

export function createAgentRun(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    trackIds: string[];
    instruction?: string;
    budget?: unknown;
    proposedPlan?: unknown;
  },
): AgentRunView {
  const activeTracks = sqlite
    .prepare(
      `SELECT t.type FROM tracks t JOIN profiles p ON p.id = t.profile_id
       WHERE p.workspace_id = ? AND t.active = '1'`,
    )
    .all(input.workspaceId) as { type: string }[];
  const activeSet = new Set(activeTracks.map((row) => row.type));
  const trackIds = [...new Set(input.trackIds)].filter((track) => activeSet.has(track));
  if (input.trackIds.length > 0 && trackIds.length !== input.trackIds.length) {
    throw new AgentRunError("INVALID_REQUEST", "Choose only active tracks for this workspace.");
  }
  const instruction = treatInstructionsAsData((input.instruction ?? "").trim());
  let plan: AgentPlan;
  try {
    plan = buildPlan(instruction, trackIds, input.proposedPlan);
  } catch (error) {
    throw new AgentRunError(
      "PLAN_INVALID",
      error instanceof Error ? error.message : "The proposed plan is invalid.",
    );
  }
  const validated = validatePlan(plan, [...TRUSTED_RUN_PERMISSIONS]);
  if (!validated.ok) throw new AgentRunError("PLAN_INVALID", validated.message);
  const budget = parseBudget(input.budget);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  sqlite
    .prepare(
      `INSERT INTO runs
       (id, workspace_id, kind, status, instruction, track_ids_json, budget_json, plan_json,
        status_detail, created_at, updated_at)
       VALUES (?, ?, 'agent', 'pending_review', ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.workspaceId,
      instruction || null,
      JSON.stringify(trackIds),
      JSON.stringify(budget),
      JSON.stringify(validated.plan),
      "Review the proposed steps before execution.",
      now,
      now,
    );
  const run = getAgentRun(sqlite, input.workspaceId, id);
  if (!run) throw new AgentRunError("RUN_NOT_FOUND", "The run could not be created.", 500);
  return run;
}

function enqueueAgent(sqlite: Database.Database, run: AgentRunView): void {
  const row = sqlite.prepare("SELECT workspace_id FROM runs WHERE id = ?").get(run.id) as
    | { workspace_id: string }
    | undefined;
  if (!row) throw new AgentRunError("RUN_NOT_FOUND", "The run no longer exists.", 404);
  const { job } = enqueueJob(sqlite, {
    workspaceId: row.workspace_id,
    kind: "agent.execute",
    payload: { runId: run.id },
    dedupeKey: `agent:${run.id}`,
  });
  sqlite.prepare("INSERT OR IGNORE INTO run_jobs (run_id, job_id) VALUES (?, ?)").run(run.id, job.id);
}

export function approveAgentRun(
  sqlite: Database.Database,
  workspaceId: string,
  runId: string,
): AgentRunView {
  const run = getAgentRun(sqlite, workspaceId, runId);
  if (!run) throw new AgentRunError("RUN_NOT_FOUND", "That run is not available.", 404);
  if (run.status !== "pending_review") {
    throw new AgentRunError("INVALID_STATE", "Only a plan awaiting review can be approved.");
  }
  const now = new Date().toISOString();
  sqlite
    .prepare(
      `UPDATE runs SET status = 'queued', status_detail = 'Approved; waiting for the worker.',
       updated_at = ? WHERE id = ? AND workspace_id = ? AND status = 'pending_review'`,
    )
    .run(now, runId, workspaceId);
  enqueueAgent(sqlite, run);
  return getAgentRun(sqlite, workspaceId, runId) as AgentRunView;
}

export function rejectAgentRun(
  sqlite: Database.Database,
  workspaceId: string,
  runId: string,
): AgentRunView {
  const run = getAgentRun(sqlite, workspaceId, runId);
  if (!run) throw new AgentRunError("RUN_NOT_FOUND", "That run is not available.", 404);
  if (run.status !== "pending_review") {
    throw new AgentRunError("INVALID_STATE", "Only a plan awaiting review can be rejected.");
  }
  sqlite
    .prepare(
      `UPDATE runs SET status = 'cancelled', status_detail = 'The owner rejected the plan.',
       finished_at = ?, updated_at = ? WHERE id = ? AND workspace_id = ?`,
    )
    .run(new Date().toISOString(), new Date().toISOString(), runId, workspaceId);
  return getAgentRun(sqlite, workspaceId, runId) as AgentRunView;
}

export function requestAgentControl(
  sqlite: Database.Database,
  workspaceId: string,
  runId: string,
  action: "pause" | "resume" | "cancel" | "retry",
): AgentRunView {
  const run = getAgentRun(sqlite, workspaceId, runId);
  if (!run) throw new AgentRunError("RUN_NOT_FOUND", "That run is not available.", 404);
  const now = new Date().toISOString();
  if (action === "pause") {
    if (!["queued", "running"].includes(run.status)) {
      throw new AgentRunError("INVALID_STATE", "Only a queued or running run can be paused.");
    }
    sqlite
      .prepare(
        `UPDATE runs SET pause_requested = 1, status = 'paused', status_detail = 'Paused before the next step.',
         updated_at = ? WHERE id = ? AND workspace_id = ?`,
      )
      .run(now, runId, workspaceId);
  } else if (action === "resume") {
    if (run.status !== "paused") {
      throw new AgentRunError("INVALID_STATE", "Only a paused run can be resumed.");
    }
    sqlite
      .prepare(
        `UPDATE runs SET pause_requested = 0, status = 'queued',
         status_detail = 'Resumed; waiting for the next eligible step.', updated_at = ?
         WHERE id = ? AND workspace_id = ?`,
      )
      .run(now, runId, workspaceId);
    enqueueAgent(sqlite, run);
  } else if (action === "cancel") {
    if (!["pending_review", "queued", "running", "paused", "failed"].includes(run.status)) {
      throw new AgentRunError("INVALID_STATE", "This run can no longer be cancelled.");
    }
    sqlite
      .prepare(
        `UPDATE runs SET cancel_requested = 1, status = 'cancelled',
         status_detail = 'Cancelled by the owner.', finished_at = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ?`,
      )
      .run(now, now, runId, workspaceId);
  } else {
    if (!["failed", "cancelled", "completed_with_errors"].includes(run.status)) {
      throw new AgentRunError("INVALID_STATE", "Only a failed or cancelled run can be retried.");
    }
    sqlite
      .prepare(
        `UPDATE runs SET status = 'queued', cancel_requested = 0, pause_requested = 0,
         status_detail = 'Retry requested by the owner.', finished_at = NULL, updated_at = ?
         WHERE id = ? AND workspace_id = ?`,
      )
      .run(now, runId, workspaceId);
    enqueueAgent(sqlite, run);
  }
  return getAgentRun(sqlite, workspaceId, runId) as AgentRunView;
}

function saveStep(
  sqlite: Database.Database,
  runId: string,
  input: {
    key: string;
    name: string;
    status: "completed" | "failed";
    durationMs: number;
    args: unknown;
    output: unknown;
    error?: string;
    artifacts: string[];
  },
): void {
  const now = new Date().toISOString();
  sqlite
    .prepare(
      `INSERT INTO run_steps
       (run_id, step_key, step_name, status, duration_ms, input_json, output_json,
        artifact_refs_json, error, attempt, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
       ON CONFLICT(run_id, step_key) DO UPDATE SET
         status = excluded.status, duration_ms = excluded.duration_ms,
         output_json = excluded.output_json, artifact_refs_json = excluded.artifact_refs_json,
         error = excluded.error, updated_at = excluded.updated_at,
         attempt = run_steps.attempt + 1`,
    )
    .run(
      runId,
      input.key,
      input.name,
      input.status,
      input.durationMs,
      JSON.stringify(redactAgentValue(input.args)),
      JSON.stringify(redactAgentValue(input.output)),
      JSON.stringify(input.artifacts),
      input.error ?? null,
      now,
    );
}

export interface AgentExecutionResult {
  outcome: "completed" | "partial" | "paused" | "cancelled" | "failed";
  detail: string;
}

export function executeAgentRun(
  sqlite: Database.Database,
  workspaceId: string,
  runId: string,
): AgentExecutionResult {
  const run = getAgentRun(sqlite, workspaceId, runId);
  if (!run) throw new AgentRunError("RUN_NOT_FOUND", "That run is not available.", 404);
  if (run.cancelRequested || run.status === "cancelled") return { outcome: "cancelled", detail: "Cancelled." };
  if (run.status === "pending_review") {
    return { outcome: "failed", detail: "The plan has not been approved." };
  }
  if (run.pauseRequested || run.status === "paused" || isPaused(sqlite, workspaceId)) {
    return { outcome: "paused", detail: "Paused before the next step." };
  }
  const now = new Date().toISOString();
  sqlite
    .prepare(
      `UPDATE runs SET status = 'running', status_detail = 'Executing approved steps.',
       started_at = COALESCE(started_at, ?), updated_at = ? WHERE id = ? AND workspace_id = ?`,
    )
    .run(now, now, runId, workspaceId);
  const start = Date.now();
  const steps = run.plan.steps.slice(0, run.budget.maxSteps);
  let failed = 0;
  let completed = 0;
  let reservedCredits = 0;
  for (let index = 0; index < steps.length; index += 1) {
    const key = stepKey(index);
    const current = getAgentRun(sqlite, workspaceId, runId);
    if (!current) return { outcome: "failed", detail: "The run no longer exists." };
    if (current.cancelRequested || current.status === "cancelled") {
      return { outcome: "cancelled", detail: `Cancelled after ${completed} completed steps.` };
    }
    if (current.pauseRequested || current.status === "paused" || isPaused(sqlite, workspaceId)) {
      sqlite
        .prepare("UPDATE runs SET status = 'paused', status_detail = 'Paused before the next step.', updated_at = ? WHERE id = ?")
        .run(new Date().toISOString(), runId);
      return { outcome: "paused", detail: `Paused after ${completed} completed steps.` };
    }
    if (Date.now() - start > run.budget.maxMs) {
      failed += 1;
      break;
    }
    const existing = current.steps.find((step) => step.stepKey === key);
    if (existing?.status === "completed") continue;
    const stepStart = Date.now();
    const step = steps[index];
    const creditCost = TOOL_CREDIT_COSTS[step.tool] ?? 0;
    if (reservedCredits + creditCost > run.budget.maxCredits) {
      failed += 1;
      saveStep(sqlite, runId, {
        key,
        name: step.tool,
        status: "failed",
        durationMs: 0,
        args: step.args,
        output: {},
        artifacts: [],
        error: "BUDGET_EXHAUSTED: The credit reservation limit was reached.",
      });
      break;
    }
    reservedCredits += creditCost;
    const readOnly = step.tool.startsWith("get_") || step.tool.startsWith("list_");
    const attemptsAllowed = 1 + (readOnly ? run.budget.maxRetries : 0);
    let result: ReturnType<typeof executeTool> | null = null;
    let lastError: unknown = null;
    for (let attempt = 0; attempt < attemptsAllowed; attempt += 1) {
      if (Date.now() - start > run.budget.maxMs) break;
      try {
        result = executeTool(
          { sqlite, workspaceId, allowedPermissions: [...TRUSTED_RUN_PERMISSIONS] },
          step.tool,
          step.args,
        );
        break;
      } catch (error) {
        lastError = error;
      }
    }
    if (result) {
      saveStep(sqlite, runId, {
        key,
        name: step.tool,
        status: "completed",
        durationMs: Date.now() - stepStart,
        args: step.args,
        output: result.data,
        artifacts: result.artifacts?.refs ?? [],
      });
      completed += 1;
    } else {
      failed += 1;
      saveStep(sqlite, runId, {
        key,
        name: step.tool,
        status: "failed",
        durationMs: Date.now() - stepStart,
        args: step.args,
        output: {},
        artifacts: [],
        error:
          lastError instanceof AgentToolError
            ? `${lastError.code}: ${lastError.message}`
            : "BUDGET_EXHAUSTED: The elapsed-time limit was reached.",
      });
    }
    sqlite
      .prepare(
        `UPDATE runs SET updated_at = ?,
         result_json = ? WHERE id = ?`,
      )
      .run(
        new Date().toISOString(),
        JSON.stringify({
          completed,
          failed,
          steps: steps.length,
          elapsedMs: Date.now() - start,
        }),
        runId,
      );
    if (Date.now() - start > run.budget.maxMs) {
      failed += 1;
      break;
    }
  }
  const status = failed > 0 ? "completed_with_errors" : "completed";
  const detail =
    failed > 0
      ? `${completed} steps completed and ${failed} failed or exceeded the run limit.`
      : `${completed} steps completed.`;
  sqlite
    .prepare(
      `UPDATE runs SET status = ?, status_detail = ?, finished_at = ?, updated_at = ?,
       result_json = ? WHERE id = ? AND workspace_id = ?`,
    )
    .run(
      status,
      detail,
      new Date().toISOString(),
      new Date().toISOString(),
      JSON.stringify({ completed, failed, steps: steps.length, elapsedMs: Date.now() - start }),
      runId,
      workspaceId,
    );
  return { outcome: failed > 0 ? "partial" : "completed", detail };
}

export function createCheckpoint(steps: StepRecord[], paused: boolean): Checkpoint {
  return { steps, paused };
}

export function loadCheckpoint(sqlite: Database.Database, checkpointId: string): Checkpoint | null {
  const row = sqlite
    .prepare("SELECT steps_json, paused FROM agent_checkpoints WHERE id = ?")
    .get(checkpointId) as { steps_json: string; paused: number } | undefined;
  if (!row) return null;
  return { steps: JSON.parse(row.steps_json), paused: row.paused === 1 };
}

export function saveCheckpoint(
  sqlite: Database.Database,
  id: string,
  checkpoint: Checkpoint,
): void {
  sqlite
    .prepare(
      `INSERT INTO agent_checkpoints (id, steps_json, paused) VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET steps_json = excluded.steps_json, paused = excluded.paused`,
    )
    .run(id, JSON.stringify(checkpoint.steps), checkpoint.paused ? 1 : 0);
}

export function setPause(sqlite: Database.Database, workspaceId: string, paused: boolean): void {
  sqlite
    .prepare(
      `INSERT INTO agent_controls (id, workspace_id, paused) VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET paused = excluded.paused`,
    )
    .run(workspaceId, workspaceId, paused ? 1 : 0);
}

export function isPaused(sqlite: Database.Database, workspaceId: string): boolean {
  const row = sqlite
    .prepare("SELECT paused FROM agent_controls WHERE workspace_id = ?")
    .get(workspaceId) as { paused: number } | undefined;
  return row?.paused === 1;
}

export function recordToolActivity(
  sqlite: Database.Database,
  input: {
    tool: string;
    durationMs: number;
    status: "completed" | "failed";
    usage?: Record<string, unknown>;
    sources?: string[];
    fileRefs?: string[];
    error?: string;
    workspaceId?: string;
    runId?: string;
    stepKey?: string;
    artifactRefs?: string[];
  },
): void {
  sqlite
    .prepare(
      `INSERT INTO agent_activity
       (id, tool, duration_ms, status, usage, sources, file_refs, error, created_at,
        workspace_id, run_id, step_key, artifact_refs_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      crypto.randomUUID(),
      input.tool,
      input.durationMs,
      input.status,
      input.usage ? JSON.stringify(redactAgentValue(input.usage)) : null,
      input.sources ? JSON.stringify(input.sources) : null,
      input.fileRefs ? JSON.stringify(input.fileRefs) : null,
      input.error ?? null,
      new Date().toISOString(),
      input.workspaceId ?? null,
      input.runId ?? null,
      input.stepKey ?? null,
      JSON.stringify(input.artifactRefs ?? []),
    );
}
