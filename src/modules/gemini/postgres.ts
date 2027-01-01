import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import {
  withPostgresTransaction,
  type PostgresTenantContext,
} from "@/db/postgres/pool";
import {
  buildProfileExtractionPrompt,
  parseProfileExtractionResult,
  ProfileExtractionError,
  type ExtractedFact,
} from "@/integrations/gemini";
import { createStagingProposedFactsWithClient } from "@/modules/profile/postgres";
import { GeminiStageError } from "./errors";
import {
  effectiveGeminiLimit,
  GEMINI_BUDGET_PERIODS,
  type GeminiBudgetPeriod,
} from "./limits";
import {
  geminiLiveEnabled,
  geminiStagingEnabled,
  GEMINI_CONSENT_POLICY_TEXT,
  GEMINI_CONSENT_POLICY_VERSION,
  type StagingGeminiRuntime,
} from "./runtime";

export interface GeminiConsentDto {
  id: string;
  status: "granted" | "withdrawn";
  policyVersion: string;
  policyText: string;
  recordedAt: string;
  current: boolean;
}

export interface GeminiBudgetDto {
  unitType: "request";
  period: "daily" | "monthly" | "total";
  resetPolicy: "calendar_utc";
  limitUnits: number;
  usedUnits: number;
  remainingUnits: number | null;
  enabled: boolean;
}

export interface GeminiStatusDto {
  featureEnabled: boolean;
  liveEnabled: boolean;
  provider: "gemini";
  policyVersion: string;
  policyText: string;
  consent: GeminiConsentDto | null;
  /** Most restrictive configured period, kept for status compatibility. */
  budget: GeminiBudgetDto | null;
  /** One entry per configured period (daily, monthly, total when complete). */
  budgets: GeminiBudgetDto[];
  blockedReason:
    | "FEATURE_DISABLED"
    | "CONSENT_REQUIRED"
    | "BUDGET_NOT_CONFIGURED"
    | "BUDGET_EXHAUSTED"
    | null;
  manualEntryAvailable: true;
}

type ConsentRow = {
  id: string;
  status: "granted" | "withdrawn";
  policy_version: string;
  policy_text: string;
  recorded_at: Date;
};

type BudgetRow = {
  unit_type: "request";
  period: "daily" | "monthly" | "total";
  reset_policy: "calendar_utc";
  limit_units: string;
  enabled: boolean;
};

function periodRange(period: BudgetRow["period"], at = new Date()) {
  if (period === "total") {
    return { start: new Date(0), end: new Date("2100-01-01T00:00:00.000Z") };
  }
  const year = at.getUTCFullYear();
  const month = at.getUTCMonth();
  const day = at.getUTCDate();
  if (period === "daily") {
    return {
      start: new Date(Date.UTC(year, month, day)),
      end: new Date(Date.UTC(year, month, day + 1)),
    };
  }
  return {
    start: new Date(Date.UTC(year, month, 1)),
    end: new Date(Date.UTC(year, month + 1, 1)),
  };
}

function consentDto(row: ConsentRow | undefined): GeminiConsentDto | null {
  if (!row) return null;
  return {
    id: row.id,
    status: row.status,
    policyVersion: row.policy_version,
    policyText: row.policy_text,
    recordedAt: row.recorded_at.toISOString(),
    current:
      row.status === "granted" &&
      row.policy_version === GEMINI_CONSENT_POLICY_VERSION,
  };
}

async function latestConsent(
  client: Pick<import("pg").PoolClient, "query">,
  workspaceId: string,
) {
  const result = await client.query<ConsentRow>(
    `SELECT id, status, policy_version, policy_text, recorded_at
       FROM gemini_consents
      WHERE workspace_id = $1
      ORDER BY recorded_at DESC, id DESC
      LIMIT 1`,
    [workspaceId],
  );
  return result.rows[0];
}

async function releaseStaleReservations(
  client: Pick<import("pg").PoolClient, "query">,
  workspaceId: string,
) {
  await client.query(
    `UPDATE usage_ledger
        SET status = 'failed', outcome = 'reservation_expired',
            actual_units = 0, settled_at = now(), updated_at = now()
      WHERE workspace_id = $1
        AND provider = 'gemini'
        AND status = 'reserved'
        AND request_id IS NOT NULL
        AND created_at < now() - interval '2 minutes'`,
    [workspaceId],
  );
}

async function activeUsage(
  client: Pick<import("pg").PoolClient, "query">,
  workspaceId: string,
  budget: BudgetRow,
  at = new Date(),
) {
  const range = periodRange(budget.period, at);
  const result = await client.query<{ used: string }>(
    `SELECT COALESCE(SUM(
       CASE WHEN status = 'completed'
            THEN COALESCE(actual_units, estimated_units, units)
            ELSE COALESCE(estimated_units, units) END
     ), 0)::text AS used
       FROM usage_ledger
      WHERE workspace_id = $1
        AND provider = 'gemini'
        AND unit_type = $2
        AND status IN ('reserved', 'completed')
        AND created_at >= $3
        AND created_at < $4`,
    [workspaceId, budget.unit_type, range.start, range.end],
  );
  return Number(result.rows[0]?.used ?? 0);
}

export async function getGeminiStatus(
  pool: Pool,
  tenant: PostgresTenantContext,
): Promise<GeminiStatusDto> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    await releaseStaleReservations(client, tenant.workspaceId);
    const consent = consentDto(await latestConsent(client, tenant.workspaceId));
    const budgetResult = await client.query<BudgetRow>(
      `SELECT unit_type, period, reset_policy, limit_units, enabled
         FROM gemini_budgets
        WHERE workspace_id = $1 AND provider = 'gemini'`,
      [tenant.workspaceId],
    );
    const byPeriod = new Map<GeminiBudgetPeriod, GeminiBudgetDto>();
    for (const row of budgetResult.rows) {
      const used = await activeUsage(client, tenant.workspaceId, row);
      const limit = effectiveGeminiLimit(row.period, Number(row.limit_units));
      byPeriod.set(row.period, {
        unitType: row.unit_type,
        period: row.period,
        resetPolicy: row.reset_policy,
        limitUnits: limit,
        usedUnits: used,
        remainingUnits: Math.max(0, limit - used),
        enabled: row.enabled,
      });
    }
    const budgets = GEMINI_BUDGET_PERIODS.map((period) =>
      byPeriod.get(period),
    ).filter((item): item is GeminiBudgetDto => item !== undefined);
    const budget =
      budgets.length === 0
        ? null
        : budgets.reduce((tightest, item) => {
            const currentRemaining = tightest.remainingUnits ?? Number.POSITIVE_INFINITY;
            const candidateRemaining = item.remainingUnits ?? Number.POSITIVE_INFINITY;
            return candidateRemaining < currentRemaining ? item : tightest;
          });
    const budgetsComplete = GEMINI_BUDGET_PERIODS.every((period) => {
      const item = byPeriod.get(period);
      return Boolean(item && item.enabled);
    });

    const featureEnabled = geminiStagingEnabled();
    const blockedReason: GeminiStatusDto["blockedReason"] = !featureEnabled
      ? "FEATURE_DISABLED"
      : !consent?.current
        ? "CONSENT_REQUIRED"
        : !budgetsComplete
          ? "BUDGET_NOT_CONFIGURED"
          : budgets.some(
                (item) => item.remainingUnits !== null && item.remainingUnits <= 0,
              )
            ? "BUDGET_EXHAUSTED"
            : null;

    return {
      featureEnabled,
      liveEnabled: geminiLiveEnabled(),
      provider: "gemini",
      policyVersion: GEMINI_CONSENT_POLICY_VERSION,
      policyText: GEMINI_CONSENT_POLICY_TEXT,
      consent,
      budget,
      budgets,
      blockedReason,
      manualEntryAvailable: true,
    };
  });
}

export async function recordGeminiConsent(
  pool: Pool,
  tenant: PostgresTenantContext,
  action: "grant" | "withdraw",
  policyVersion: string,
): Promise<GeminiConsentDto> {
  if (policyVersion !== GEMINI_CONSENT_POLICY_VERSION) {
    throw new GeminiStageError(
      "CONSENT_REQUIRED",
      "The consent policy changed. Reload and review the current policy.",
    );
  }
  return withPostgresTransaction(pool, tenant, async (client) => {
    const previous = await latestConsent(client, tenant.workspaceId);
    const desiredStatus = action === "grant" ? "granted" : "withdrawn";
    if (previous?.status === desiredStatus && previous.policy_version === policyVersion) {
      return consentDto(previous) as GeminiConsentDto;
    }
    const inserted = await client.query<ConsentRow>(
      `INSERT INTO gemini_consents
         (id, workspace_id, user_id, provider, purpose, policy_version,
          policy_text, status)
       VALUES ($1, $2, $3, 'gemini', 'profile_extraction', $4, $5, $6)
       RETURNING id, status, policy_version, policy_text, recorded_at`,
      [
        randomUUID(),
        tenant.workspaceId,
        tenant.userId,
        policyVersion,
        GEMINI_CONSENT_POLICY_TEXT,
        desiredStatus,
      ],
    );
    await client.query(
      `UPDATE profiles SET ai_processing_consent = $2, updated_at = now()
        WHERE workspace_id = $1`,
      [tenant.workspaceId, action === "grant"],
    );
    return consentDto(inserted.rows[0]) as GeminiConsentDto;
  });
}

export async function setStagingGeminiBudget(
  pool: Pool,
  tenant: PostgresTenantContext,
  input: {
    daily: number;
    monthly: number;
    total: number;
    enabled: boolean;
  },
): Promise<void> {
  for (const period of GEMINI_BUDGET_PERIODS) {
    const value = input[period];
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`Gemini ${period} budget limit must be a non-negative integer`);
    }
  }
  await withPostgresTransaction(pool, tenant, async (client) => {
    for (const period of GEMINI_BUDGET_PERIODS) {
      const limit = effectiveGeminiLimit(period, input[period]);
      await client.query(
        `INSERT INTO gemini_budgets
           (workspace_id, provider, unit_type, period, reset_policy, limit_units, enabled)
         VALUES ($1, 'gemini', 'request', $2, 'calendar_utc', $3, $4)
         ON CONFLICT (workspace_id, provider, period) DO UPDATE
           SET limit_units = EXCLUDED.limit_units,
               enabled = EXCLUDED.enabled,
               updated_at = now()`,
        [tenant.workspaceId, period, limit, input.enabled],
      );
    }
  });
}

export interface GeminiExtractionResultDto {
  requestId: string;
  replayed: boolean;
  facts: Array<{
    id: string;
    type: string;
    key: string;
    value: unknown;
    confidence: number;
    status: "proposed";
  }>;
  usage: {
    status: "completed";
    units: 1;
    remainingUnits: number | null;
  };
}

type UsageRow = {
  id: string;
  status: string;
  outcome: string | null;
  created_at: Date;
};

type Reservation =
  | { kind: "replay"; facts: Array<Record<string, unknown>> }
  | { kind: "reserved" };

async function reserveRequest(
  pool: Pool,
  tenant: PostgresTenantContext,
  input: {
    requestId: string;
    model: string;
    routePath: string;
    description: string;
  },
): Promise<Reservation> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const consent = await latestConsent(client, tenant.workspaceId);
    if (
      !consent ||
      consent.status !== "granted" ||
      consent.policy_version !== GEMINI_CONSENT_POLICY_VERSION
    ) {
      throw new GeminiStageError(
        "CONSENT_REQUIRED",
        "Grant current Gemini processing consent before extraction. Manual entry remains available.",
      );
    }

    const profile = await client.query(
      "SELECT 1 FROM profiles WHERE workspace_id = $1 LIMIT 1",
      [tenant.workspaceId],
    );
    if (!profile.rows[0]) {
      throw new GeminiStageError(
        "PROFILE_REQUIRED",
        "Create the workspace profile before model-assisted extraction. Manual entry remains available.",
      );
    }

    // Budgets are operator-managed and read-only to the runtime role, so
    // serialize reservations with a transaction-scoped advisory lock instead of
    // locking the budget row with FOR UPDATE (which requires UPDATE privilege).
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [`gemini_budget:${tenant.workspaceId}`],
    );
    await releaseStaleReservations(client, tenant.workspaceId);

    const budgetResult = await client.query<BudgetRow>(
      `SELECT unit_type, period, reset_policy, limit_units, enabled
         FROM gemini_budgets
        WHERE workspace_id = $1 AND provider = 'gemini'`,
      [tenant.workspaceId],
    );
    const budgetsByPeriod = new Map<GeminiBudgetPeriod, BudgetRow>();
    for (const row of budgetResult.rows) {
      budgetsByPeriod.set(row.period, row);
    }
    for (const period of GEMINI_BUDGET_PERIODS) {
      const row = budgetsByPeriod.get(period);
      if (!row || !row.enabled) {
        throw new GeminiStageError(
          "BUDGET_NOT_CONFIGURED",
          "No active Gemini budget is configured for this workspace. Manual entry remains available.",
        );
      }
    }
    const budget = budgetsByPeriod.get("daily") as BudgetRow;

    const existing = await client.query<UsageRow>(
      `SELECT id, status, outcome, created_at
         FROM usage_ledger
        WHERE workspace_id = $1 AND request_id = $2
        FOR UPDATE`,
      [tenant.workspaceId, input.requestId],
    );
    const prior = existing.rows[0];
    if (prior) {
      if (prior.status === "completed") {
        const result = await client.query<{ facts_json: unknown }>(
          `SELECT facts_json FROM gemini_request_results
            WHERE workspace_id = $1 AND request_id = $2`,
          [tenant.workspaceId, input.requestId],
        );
        if (!result.rows[0]) {
          throw new GeminiStageError(
            "REQUEST_TERMINAL",
            "This request already finished without a replayable result. Start a new request.",
          );
        }
        return {
          kind: "replay",
          facts: result.rows[0].facts_json as Array<Record<string, unknown>>,
        };
      }
      if (prior.status === "reserved") {
        // Stale reservations were already released above; a surviving
        // reservation is still within the in-flight window.
        throw new GeminiStageError(
          "REQUEST_IN_PROGRESS",
          "This request is still in progress. Retry it later with the same request id.",
          true,
        );
      }
      throw new GeminiStageError(
        "REQUEST_TERMINAL",
        "This request already ended without a reusable result. Start a new request or enter facts manually.",
      );
    }

    for (const period of GEMINI_BUDGET_PERIODS) {
      const row = budgetsByPeriod.get(period) as BudgetRow;
      const used = await activeUsage(client, tenant.workspaceId, row);
      const limit = effectiveGeminiLimit(period, Number(row.limit_units));
      if (used + 1 > limit) {
        throw new GeminiStageError(
          "BUDGET_EXHAUSTED",
          "This workspace has no Gemini budget remaining. Manual entry remains available.",
        );
      }
    }

    await client.query(
      `INSERT INTO usage_ledger
         (id, workspace_id, provider, account_scope, operation, unit_type,
          units, estimated, reservation_key, run_id, status, estimated_units,
          actual_units, policy_revision, created_at, updated_at, legacy_record_json,
          request_id, model, route_path, outcome)
       VALUES ($1, $2, 'gemini', 'workspace', 'profile_extract', $3,
               1, 1, $4, NULL, 'reserved', 1, NULL, 1, now(), now(), '{}'::jsonb,
               $4, $5, $6, NULL)`,
      [
        randomUUID(),
        tenant.workspaceId,
        budget.unit_type,
        input.requestId,
        input.model,
        input.routePath,
      ],
    );
    return { kind: "reserved" };
  });
}

async function settleFailure(
  pool: Pool,
  tenant: PostgresTenantContext,
  requestId: string,
  status: "failed" | "cancelled",
  outcome: string,
) {
  await withPostgresTransaction(pool, tenant, async (client) => {
    await client.query(
      `UPDATE usage_ledger
          SET status = $3, outcome = $4, actual_units = 0,
              settled_at = now(), updated_at = now()
        WHERE workspace_id = $1 AND request_id = $2 AND status = 'reserved'`,
      [tenant.workspaceId, requestId, status, outcome],
    );
  });
}

export async function extractStagingProfileWithGemini(
  pool: Pool,
  tenant: PostgresTenantContext,
  runtime: StagingGeminiRuntime,
  input: {
    description: string;
    requestId: string;
    signal?: AbortSignal;
    evidenceItemId?: string | null;
  },
): Promise<GeminiExtractionResultDto> {
  if (!geminiStagingEnabled()) {
    throw new GeminiStageError(
      "FEATURE_DISABLED",
      "Model-assisted extraction is disabled. You can add profile facts manually.",
    );
  }
  const reservation = await reserveRequest(pool, tenant, {
    requestId: input.requestId,
    model: runtime.model,
    routePath: runtime.routePath,
    description: input.description,
  });
  if (reservation.kind === "replay") {
    const status = await getGeminiStatus(pool, tenant);
    return {
      requestId: input.requestId,
      replayed: true,
      facts: reservation.facts.map((fact) => ({
        id: String(fact.id ?? ""),
        type: String(fact.type ?? ""),
        key: String(fact.key ?? ""),
        value: fact.value,
        confidence: Number(fact.confidence ?? 0),
        status: "proposed" as const,
      })),
      usage: {
        status: "completed",
        units: 1,
        remainingUnits: status.budget?.remainingUnits ?? null,
      },
    };
  }

  let raw: unknown;
  try {
    raw = await runtime.transport.generate(runtime.connector, {
      model: runtime.model,
      prompt: buildProfileExtractionPrompt(input.description),
      signal: input.signal,
    });
  } catch (error) {
    const aborted =
      input.signal?.aborted ||
      (error instanceof Error && error.name === "AbortError");
    await settleFailure(
      pool,
      tenant,
      input.requestId,
      aborted ? "cancelled" : "failed",
      aborted ? "cancelled" : "provider_error",
    );
    throw new GeminiStageError(
      aborted ? "CANCELLED" : "MODEL_UNAVAILABLE",
      aborted
        ? "Extraction was cancelled. No completed usage was recorded. Manual entry remains available."
        : "The model did not complete the request. No completed usage was recorded. Manual entry remains available.",
      !aborted,
    );
  }

  let facts: ExtractedFact[];
  try {
    facts = parseProfileExtractionResult(raw);
  } catch (error) {
    await settleFailure(
      pool,
      tenant,
      input.requestId,
      "failed",
      "invalid_output",
    );
    if (error instanceof ProfileExtractionError) {
      throw new GeminiStageError(
        "INVALID_OUTPUT",
        "The model response was not valid. No completed usage was recorded. Manual entry remains available.",
      );
    }
    throw error;
  }

  const proposed = await withPostgresTransaction(pool, tenant, async (client) => {
    const settled = await client.query<UsageRow>(
      `UPDATE usage_ledger
          SET status = 'completed', outcome = 'completed', actual_units = 1,
              settled_at = now(), updated_at = now()
        WHERE workspace_id = $1 AND request_id = $2 AND status = 'reserved'
        RETURNING id, status, outcome, created_at`,
      [tenant.workspaceId, input.requestId],
    );
    if (!settled.rows[0]) {
      throw new GeminiStageError(
        "REQUEST_TERMINAL",
        "This request was already settled by another process. Reload the profile.",
      );
    }
    const proposed = await createStagingProposedFactsWithClient(
      client,
      tenant,
      facts,
      { evidenceItemId: input.evidenceItemId ?? null },
    );
    await client.query(
      `INSERT INTO gemini_request_results (workspace_id, request_id, facts_json)
       VALUES ($1, $2, $3::jsonb)`,
      [tenant.workspaceId, input.requestId, JSON.stringify(proposed)],
    );
    return proposed;
  });
  const status = await getGeminiStatus(pool, tenant);
  return {
    requestId: input.requestId,
    replayed: false,
    facts: proposed.map((fact) => ({
      id: fact.id,
      type: fact.type,
      key: fact.key,
      value: fact.value,
      confidence: fact.confidence,
      status: "proposed" as const,
    })),
    usage: {
      status: "completed" as const,
      units: 1 as const,
      remainingUnits: status.budget?.remainingUnits ?? null,
    },
  };
}

export async function getGeminiLedgerTotals(
  pool: Pool,
  tenant: PostgresTenantContext,
): Promise<
  Array<{
    status: string;
    requests: number;
    units: number;
  }>
> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<{
      status: string;
      requests: string;
      units: string;
    }>(
      `SELECT status, count(*)::text AS requests,
              COALESCE(SUM(COALESCE(actual_units, estimated_units, units)), 0)::text AS units
         FROM usage_ledger
        WHERE workspace_id = $1 AND provider = 'gemini'
        GROUP BY status
        ORDER BY status`,
      [tenant.workspaceId],
    );
    return result.rows.map((row) => ({
      status: row.status,
      requests: Number(row.requests),
      units: Number(row.units),
    }));
  });
}
