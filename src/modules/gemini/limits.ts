/**
 * Operator-approved per-workspace Gemini request budgets. These are hard
 * ceilings: the runtime clamps any configured or admin-adjusted row to the
 * approved value for its period, so a misconfigured row can never exceed the
 * approved caps. Daily and monthly periods reset at 00:00 UTC; total is
 * lifetime for the workspace.
 */
export const GEMINI_APPROVED_LIMITS = {
  daily: 20,
  monthly: 200,
  total: 1000,
} as const;

export type GeminiBudgetPeriod = keyof typeof GEMINI_APPROVED_LIMITS;

export const GEMINI_BUDGET_PERIODS: readonly GeminiBudgetPeriod[] = [
  "daily",
  "monthly",
  "total",
] as const;

export function isGeminiBudgetPeriod(value: unknown): value is GeminiBudgetPeriod {
  return (
    value === "daily" || value === "monthly" || value === "total"
  );
}

export function effectiveGeminiLimit(
  period: GeminiBudgetPeriod,
  configured: number,
): number {
  if (!Number.isFinite(configured)) return 0;
  const rounded = Math.max(0, Math.trunc(configured));
  return Math.min(rounded, GEMINI_APPROVED_LIMITS[period]);
}
