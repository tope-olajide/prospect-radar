import type { Pool } from "pg";
import {
  withPostgresTransaction,
  type PostgresTenantContext,
} from "@/db/postgres/pool";
import type { PgQueryable } from "@/modules/profile/postgres";
import { ONBOARDING_TOTAL_STEPS } from "./index";

export interface StagingOnboardingState {
  currentStep: number;
  completedSteps: number[];
  draft: Record<string, unknown>;
  updatedAt: string | null;
}

type StateRow = {
  current_step: number;
  completed_steps_json: unknown;
  draft_json: unknown;
  updated_at: Date;
};

function clampStep(value: number): number {
  return Math.min(ONBOARDING_TOTAL_STEPS, Math.max(1, Math.trunc(value)));
}

function normaliseSteps(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(
      value
        .filter((step): step is number => typeof step === "number" && Number.isFinite(step))
        .map((step) => Math.trunc(step))
        .filter((step) => step >= 1 && step <= ONBOARDING_TOTAL_STEPS),
    ),
  ).sort((left, right) => left - right);
}

function normaliseDraft(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function toState(row: StateRow | undefined): StagingOnboardingState {
  if (!row) return { currentStep: 1, completedSteps: [], draft: {}, updatedAt: null };
  return {
    currentStep: clampStep(row.current_step),
    completedSteps: normaliseSteps(row.completed_steps_json),
    draft: normaliseDraft(row.draft_json),
    updatedAt: row.updated_at.toISOString(),
  };
}

async function readState(
  db: PgQueryable,
  workspaceId: string,
): Promise<StagingOnboardingState> {
  const result = await db.query<StateRow>(
    `SELECT current_step, completed_steps_json, draft_json, updated_at
       FROM onboarding_state WHERE workspace_id = $1`,
    [workspaceId],
  );
  return toState(result.rows[0]);
}

async function writeState(
  db: PgQueryable,
  workspaceId: string,
  input: {
    currentStep: number;
    completedSteps: number[];
    draft: Record<string, unknown>;
  },
): Promise<StagingOnboardingState> {
  const currentStep = clampStep(input.currentStep);
  const completedSteps = normaliseSteps(input.completedSteps);
  const draft = normaliseDraft(input.draft);
  const updatedAt = new Date();
  await db.query(
    `INSERT INTO onboarding_state
       (workspace_id, current_step, completed_steps_json, draft_json, updated_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (workspace_id) DO UPDATE SET
       current_step = EXCLUDED.current_step,
       completed_steps_json = EXCLUDED.completed_steps_json,
       draft_json = EXCLUDED.draft_json,
       updated_at = EXCLUDED.updated_at`,
    [
      workspaceId,
      currentStep,
      JSON.stringify(completedSteps),
      JSON.stringify(draft),
      updatedAt,
    ],
  );
  return { currentStep, completedSteps, draft, updatedAt: updatedAt.toISOString() };
}

export async function getStagingOnboardingState(
  pool: Pool,
  tenant: PostgresTenantContext,
): Promise<StagingOnboardingState> {
  return withPostgresTransaction(pool, tenant, (client) =>
    readState(client, tenant.workspaceId),
  );
}

export async function saveStagingOnboardingState(
  pool: Pool,
  tenant: PostgresTenantContext,
  input: {
    currentStep?: number;
    completedSteps?: number[];
    draft?: Record<string, unknown>;
  },
): Promise<StagingOnboardingState> {
  const { workspaceId } = tenant;
  return withPostgresTransaction(pool, tenant, async (client) => {
    const existing = await readState(client, workspaceId);
    return writeState(client, workspaceId, {
      currentStep: input.currentStep ?? existing.currentStep,
      completedSteps: input.completedSteps ?? existing.completedSteps,
      draft: input.draft ?? existing.draft,
    });
  });
}

async function completeStep(
  db: PgQueryable,
  workspaceId: string,
  step: number,
  draft?: Record<string, unknown>,
): Promise<StagingOnboardingState> {
  const existing = await readState(db, workspaceId);
  return writeState(db, workspaceId, {
    currentStep: clampStep(Math.max(step + 1, existing.currentStep)),
    completedSteps: [...existing.completedSteps, step],
    draft: draft ?? existing.draft,
  });
}

export async function completeStagingOnboardingStep(
  pool: Pool,
  tenant: PostgresTenantContext,
  step: number,
  draft?: Record<string, unknown>,
): Promise<StagingOnboardingState> {
  return withPostgresTransaction(pool, tenant, (client) =>
    completeStep(client, tenant.workspaceId, step, draft),
  );
}

export type FinishStagingOnboardingResult =
  | { kind: "profile_missing" }
  | { kind: "profile_incomplete" }
  | { kind: "track_incomplete" }
  | { kind: "ok"; state: StagingOnboardingState };

export async function finishStagingOnboarding(
  pool: Pool,
  tenant: PostgresTenantContext,
): Promise<FinishStagingOnboardingResult> {
  const { workspaceId } = tenant;
  return withPostgresTransaction(pool, tenant, async (client) => {
    const profile = await client.query<{ id: string }>(
      "SELECT id FROM profiles WHERE workspace_id = $1",
      [workspaceId],
    );
    if (!profile.rows[0]) return { kind: "profile_missing" };

    const fact = await client.query(
      `SELECT 1 FROM profile_facts
        WHERE workspace_id = $1 AND profile_id = $2 AND status = 'confirmed' LIMIT 1`,
      [workspaceId, profile.rows[0].id],
    );
    if (!fact.rowCount) return { kind: "profile_incomplete" };

    const track = await client.query(
      `SELECT 1 FROM tracks
        WHERE workspace_id = $1 AND profile_id = $2 AND active = true LIMIT 1`,
      [workspaceId, profile.rows[0].id],
    );
    if (!track.rowCount) return { kind: "track_incomplete" };

    const existing = await readState(client, workspaceId);
    const state = await writeState(client, workspaceId, {
      currentStep: ONBOARDING_TOTAL_STEPS,
      completedSteps: Array.from({ length: ONBOARDING_TOTAL_STEPS }, (_, index) => index + 1),
      draft: existing.draft,
    });
    return { kind: "ok", state };
  });
}
