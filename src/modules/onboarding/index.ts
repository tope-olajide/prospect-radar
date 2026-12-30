import type Database from "better-sqlite3";

export const ONBOARDING_TOTAL_STEPS = 4;

export interface OnboardingState {
  currentStep: number;
  completedSteps: number[];
  draft: Record<string, unknown>;
  updatedAt: string | null;
}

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
  ).sort((a, b) => a - b);
}

function rowToState(row: {
  current_step: number;
  completed_steps_json: string;
  draft_json: string;
  updated_at: string;
}): OnboardingState {
  let steps: unknown = [];
  let draft: unknown = {};
  try {
    steps = JSON.parse(row.completed_steps_json);
  } catch {}
  try {
    draft = JSON.parse(row.draft_json);
  } catch {}
  return {
    currentStep: clampStep(row.current_step),
    completedSteps: normaliseSteps(steps),
    draft: draft && typeof draft === "object" && !Array.isArray(draft) ? (draft as Record<string, unknown>) : {},
    updatedAt: row.updated_at,
  };
}

export function getOnboardingState(sqlite: Database.Database, workspaceId: string): OnboardingState {
  const row = sqlite
    .prepare(
      "SELECT current_step, completed_steps_json, draft_json, updated_at FROM onboarding_state WHERE workspace_id = ?",
    )
    .get(workspaceId) as
    | { current_step: number; completed_steps_json: string; draft_json: string; updated_at: string }
    | undefined;
  if (!row) {
    return { currentStep: 1, completedSteps: [], draft: {}, updatedAt: null };
  }
  return rowToState(row);
}

export function saveOnboardingState(
  sqlite: Database.Database,
  workspaceId: string,
  input: { currentStep?: number; completedSteps?: number[]; draft?: Record<string, unknown> },
): OnboardingState {
  const existing = getOnboardingState(sqlite, workspaceId);
  const currentStep = clampStep(input.currentStep ?? existing.currentStep);
  const completedSteps = normaliseSteps(input.completedSteps ?? existing.completedSteps);
  const draft = input.draft ?? existing.draft;
  const updatedAt = new Date().toISOString();
  sqlite
    .prepare(
      `INSERT INTO onboarding_state (workspace_id, current_step, completed_steps_json, draft_json, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id) DO UPDATE SET current_step = excluded.current_step,
         completed_steps_json = excluded.completed_steps_json, draft_json = excluded.draft_json,
         updated_at = excluded.updated_at`,
    )
    .run(workspaceId, currentStep, JSON.stringify(completedSteps), JSON.stringify(draft), updatedAt);
  return { currentStep, completedSteps, draft, updatedAt };
}

export function completeOnboardingStep(
  sqlite: Database.Database,
  workspaceId: string,
  step: number,
  draft?: Record<string, unknown>,
): OnboardingState {
  const existing = getOnboardingState(sqlite, workspaceId);
  const completedSteps = normaliseSteps([...existing.completedSteps, step]);
  const currentStep = clampStep(Math.max(step + 1, existing.currentStep));
  return saveOnboardingState(sqlite, workspaceId, {
    currentStep,
    completedSteps,
    draft: draft ?? existing.draft,
  });
}
