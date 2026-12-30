import crypto from "node:crypto";
import type Database from "better-sqlite3";

export interface ContributionInput {
  workspaceId: string;
  runId?: string | null;
  stepKey?: string | null;
  provider: string;
  operation: string;
  decision: "selected" | "fallback" | "skipped" | "denied";
  reason: string;
  usageUnit?: string;
  estimatedUnits?: number;
  fixture?: boolean;
}

export interface ContributionDto {
  id: string;
  runId: string | null;
  stepKey: string | null;
  provider: string;
  operation: string;
  decision: string;
  reason: string;
  outcome: string;
  usageUnit: string;
  estimatedUnits: number;
  actualUnits: number | null;
  usageProvenance: string;
  cacheHit: boolean;
  fixture: boolean;
  opportunityIds: string[];
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

type ContributionRow = {
  id: string;
  run_id: string | null;
  step_key: string | null;
  provider: string;
  operation: string;
  decision: string;
  reason: string;
  outcome: string;
  usage_unit: string;
  estimated_units: number;
  actual_units: number | null;
  usage_provenance: string;
  cache_hit: number;
  fixture: number;
  opportunity_ids_json: string;
  error_message: string | null;
  created_at: string;
  updated_at: string;
};

function parseIds(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function toDto(row: ContributionRow): ContributionDto {
  return {
    id: row.id,
    runId: row.run_id,
    stepKey: row.step_key,
    provider: row.provider,
    operation: row.operation,
    decision: row.decision,
    reason: row.reason,
    outcome: row.outcome,
    usageUnit: row.usage_unit,
    estimatedUnits: row.estimated_units,
    actualUnits: row.actual_units,
    usageProvenance: row.usage_provenance,
    cacheHit: row.cache_hit === 1,
    fixture: row.fixture === 1,
    opportunityIds: parseIds(row.opportunity_ids_json),
    errorMessage: row.error_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function beginContribution(
  sqlite: Database.Database,
  input: ContributionInput,
): string {
  const id = `cnt_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  sqlite
    .prepare(
      `INSERT INTO provider_contributions
       (id, workspace_id, run_id, step_key, provider, operation, decision, reason, outcome, usage_unit,
        estimated_units, usage_provenance, fixture, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'started', ?, ?, 'estimated', ?, ?, ?)`,
    )
    .run(
      id,
      input.workspaceId,
      input.runId ?? null,
      input.stepKey ?? null,
      input.provider,
      input.operation,
      input.decision,
      input.reason.slice(0, 500),
      input.usageUnit ?? "request",
      Math.max(0, input.estimatedUnits ?? 1),
      input.fixture ? 1 : 0,
      now,
      now,
    );
  return id;
}

export function finishContribution(
  sqlite: Database.Database,
  id: string,
  options: {
    outcome: "succeeded" | "failed" | "skipped" | "denied";
    opportunityIds?: string[];
    observationIds?: string[];
    actualUnits?: number | null;
    usageProvenance?: string;
    cacheHit?: boolean;
    errorMessage?: string;
  },
): void {
  const now = new Date().toISOString();
  sqlite
    .prepare(
      `UPDATE provider_contributions
       SET outcome = ?, opportunity_ids_json = ?, observation_ids_json = ?, actual_units = ?,
           usage_provenance = ?, cache_hit = ?, error_message = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(
      options.outcome,
      JSON.stringify(options.opportunityIds ?? []),
      JSON.stringify(options.observationIds ?? []),
      options.actualUnits ?? null,
      options.usageProvenance ?? "unknown",
      options.cacheHit ? 1 : 0,
      options.errorMessage ? options.errorMessage.slice(0, 300) : null,
      now,
      id,
    );
}

export function listContributions(
  sqlite: Database.Database,
  workspaceId: string,
  runId?: string,
): ContributionDto[] {
  const rows = (
    runId
      ? sqlite
          .prepare(
            `SELECT * FROM provider_contributions
             WHERE workspace_id = ? AND run_id = ? ORDER BY created_at DESC, id DESC LIMIT 200`,
          )
          .all(workspaceId, runId)
      : sqlite
          .prepare(
            `SELECT * FROM provider_contributions
             WHERE workspace_id = ? ORDER BY created_at DESC, id DESC LIMIT 200`,
          )
          .all(workspaceId)
  ) as ContributionRow[];
  return rows.map(toDto);
}
