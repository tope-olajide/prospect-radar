import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { validateConnectorReadiness, type ReadinessState } from "@/integrations/validation";
import { ProviderError, type BudgetGuard } from "@/integrations/provider-types";
import { reconcileUsage, reserveUsage } from "@/integrations/usage";

export interface ReadinessDto {
  provider: string;
  operation: string;
  state: ReadinessState;
  lastProbeAt: string | null;
  lastSuccessAt: string | null;
  resultReference: string | null;
  usageProvenance: string | null;
  detail: string | null;
  updatedAt: string;
}

type ReadinessRow = {
  provider: string;
  operation: string;
  state: ReadinessState;
  last_probe_at: string | null;
  last_success_at: string | null;
  result_reference: string | null;
  usage_provenance: string | null;
  detail: string | null;
  updated_at: string;
};

export function recordReadiness(
  sqlite: Database.Database,
  workspaceId: string,
  input: {
    provider: string;
    operation: string;
    state: ReadinessState;
    detail?: string | null;
    resultReference?: string | null;
    usageProvenance?: string | null;
    now?: Date;
  },
): void {
  const checked = validateConnectorReadiness([
    { provider: input.provider, verified: input.state === "verified", detail: input.detail ?? undefined },
  ])[0];
  const now = (input.now ?? new Date()).toISOString();
  sqlite
    .prepare(
      `INSERT INTO connector_readiness
       (workspace_id, provider, operation, state, last_probe_at, last_success_at, result_reference,
        usage_provenance, detail, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id, provider, operation) DO UPDATE SET
         state = excluded.state,
         last_probe_at = CASE WHEN excluded.state = 'configured' THEN last_probe_at ELSE excluded.last_probe_at END,
         last_success_at = CASE WHEN excluded.state = 'verified' THEN excluded.last_success_at ELSE last_success_at END,
         result_reference = COALESCE(excluded.result_reference, result_reference),
         usage_provenance = COALESCE(excluded.usage_provenance, usage_provenance),
         detail = excluded.detail, updated_at = excluded.updated_at`,
    )
    .run(
      workspaceId,
      input.provider,
      input.operation,
      input.state,
      checked.verified || input.state !== "configured" ? now : null,
      checked.verified ? now : null,
      input.resultReference ?? null,
      input.usageProvenance ?? null,
      checked.detail ?? input.detail ?? null,
      now,
    );
}

export function listReadiness(
  sqlite: Database.Database,
  workspaceId: string,
  provider?: string,
): ReadinessDto[] {
  const rows = (
    provider
      ? sqlite
          .prepare(
            `SELECT provider, operation, state, last_probe_at, last_success_at, result_reference,
                    usage_provenance, detail, updated_at
             FROM connector_readiness WHERE workspace_id = ? AND provider = ? ORDER BY operation`,
          )
          .all(workspaceId, provider)
      : sqlite
          .prepare(
            `SELECT provider, operation, state, last_probe_at, last_success_at, result_reference,
                    usage_provenance, detail, updated_at
             FROM connector_readiness WHERE workspace_id = ? ORDER BY provider, operation`,
          )
          .all(workspaceId)
  ) as ReadinessRow[];
  return rows.map((row) => ({
    provider: row.provider,
    operation: row.operation,
    state: row.state,
    lastProbeAt: row.last_probe_at,
    lastSuccessAt: row.last_success_at,
    resultReference: row.result_reference,
    usageProvenance: row.usage_provenance,
    detail: row.detail,
    updatedAt: row.updated_at,
  }));
}

function probeBudget(
  sqlite: Database.Database,
  workspaceId: string,
  provider: string,
): BudgetGuard {
  const keys = new Map<string, string>();
  return {
    reserve(key, operation, maximum) {
      const reservationKey = `probe:${workspaceId}:${provider}:${crypto.randomUUID()}:${key}`;
      keys.set(key, reservationKey);
      const reserved = reserveUsage(sqlite, {
        workspaceId,
        provider,
        operation,
        unitType: "request",
        maxUnits: maximum,
        reservationKey,
      });
      if (!reserved.ok) throw new ProviderError("BUDGET_EXHAUSTED", reserved.message);
    },
    reconcile(key, actual) {
      const reservationKey = keys.get(key);
      if (reservationKey) reconcileUsage(sqlite, reservationKey, actual);
    },
  };
}

export async function probeConnectorSearch(
  sqlite: Database.Database,
  workspaceId: string,
  input: {
    provider: string;
    authorized: boolean;
    permitted: boolean;
    createAdapter: (budget: BudgetGuard) => {
      search: (
        query: string,
        options?: { maxResults?: number; contextKey?: string },
      ) => Promise<Array<{ url: string; title: string }>>;
    } | null;
    query?: string;
  },
): Promise<ReadinessDto | null> {
  if (!input.authorized) {
    recordReadiness(sqlite, workspaceId, {
      provider: input.provider,
      operation: "search",
      state: "configured",
      detail: "Live probe was not authorized by the owner.",
    });
    return null;
  }
  if (!input.permitted) {
    recordReadiness(sqlite, workspaceId, {
      provider: input.provider,
      operation: "search",
      state: "restricted",
      detail: "Search is not a permitted operation for this connector.",
    });
    return null;
  }
  const budget = probeBudget(sqlite, workspaceId, input.provider);
  const adapter = input.createAdapter(budget);
  if (!adapter) {
    recordReadiness(sqlite, workspaceId, {
      provider: input.provider,
      operation: "search",
      state: "unverified",
      detail: "The connector is not connected or not permitted for search.",
    });
    return null;
  }
  const now = new Date().toISOString();
  recordReadiness(sqlite, workspaceId, {
    provider: input.provider,
    operation: "search",
    state: "unverified",
    detail: "Live probe started.",
    now: new Date(now),
  });
  try {
    const results = await adapter.search(input.query ?? "public freelance projects", {
      maxResults: 1,
      contextKey: `probe:${workspaceId}:${now}`,
    });
    const reference = results[0]?.url ?? "documented-empty-response";
    recordReadiness(sqlite, workspaceId, {
      provider: input.provider,
      operation: "search",
      state: "verified",
      detail: results.length > 0
        ? "A live search returned a permitted public result."
        : "A live search completed with a documented empty response.",
      resultReference: reference,
      usageProvenance: "usage-ledger:request:1",
      now: new Date(),
    });
  } catch (error) {
    const code = error instanceof ProviderError ? error.code : "PROVIDER_UNAVAILABLE";
    recordReadiness(sqlite, workspaceId, {
      provider: input.provider,
      operation: "search",
      state: code === "BUDGET_EXHAUSTED" ? "unverified" : "unavailable",
      detail:
        code === "BUDGET_EXHAUSTED"
          ? "The free allowance was insufficient for a live probe."
          : "The live probe did not complete; the provider remains unverified.",
      now: new Date(),
    });
  }
  return listReadiness(sqlite, workspaceId, input.provider).find((item) => item.operation === "search") ?? null;
}
