import crypto from "node:crypto";
import type Database from "better-sqlite3";
import {
  getProviderPolicy,
  providerReadyForUnattended,
  type UnitLimit,
  type UsageUnit,
} from "@/modules/discovery/settings";

export interface UsageEntry {
  provider: string;
  units: number;
  estimated: boolean;
}

export interface ReservationInput {
  workspaceId: string;
  provider: string;
  operation: string;
  unitType: UsageUnit;
  maxUnits: number;
  reservationKey: string;
  accountScope?: string;
  runId?: string | null;
  now?: Date;
}

export interface UsageReservation {
  id: string;
  reservationKey: string;
  provider: string;
  operation: string;
  unitType: UsageUnit;
  reservedUnits: number;
  status: string;
}

export type ReservationResult =
  | { ok: true; reservation: UsageReservation }
  | { ok: false; code: string; message: string };

function nowIso(now: Date): string {
  return now.toISOString();
}

function windowStart(now: Date, kind: "hour" | "day" | "month"): string {
  const date = new Date(now);
  if (kind === "month") return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)).toISOString();
  if (kind === "day") return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())).toISOString();
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), date.getUTCHours())).toISOString();
}

function usedUnits(
  sqlite: Database.Database,
  input: {
    provider: string;
    accountScope: string;
    unitType: UsageUnit;
    since?: string;
    runId?: string | null;
  },
): number {
  const clauses = [
    "provider = ?",
    "account_scope = ?",
    "unit_type = ?",
    "status IN ('reserved', 'reconciled', 'unknown')",
  ];
  const params: unknown[] = [input.provider, input.accountScope, input.unitType];
  if (input.since) {
    clauses.push("created_at >= ?");
    params.push(input.since);
  }
  if (input.runId) {
    clauses.push("run_id = ?");
    params.push(input.runId);
  }
  const row = sqlite
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN status = 'reconciled'
          THEN COALESCE(actual_units, estimated_units, units)
          ELSE COALESCE(estimated_units, units) END), 0) AS total
       FROM usage_ledger WHERE ${clauses.join(" AND ")}`,
    )
    .get(...params) as { total: number };
  return Number(row.total) || 0;
}

export function recordUsage(sqlite: Database.Database, entry: UsageEntry): void {
  sqlite
    .prepare(
      `INSERT INTO usage_ledger
        (id, provider, units, estimated, created_at, unit_type, status, estimated_units, actual_units, updated_at)
       VALUES (?, ?, ?, ?, ?, 'request', ?, ?, ?, ?)`,
    )
    .run(
      crypto.randomUUID(),
      entry.provider,
      entry.units,
      entry.estimated ? 1 : 0,
      new Date().toISOString(),
      entry.estimated ? "unknown" : "reconciled",
      entry.units,
      entry.estimated ? null : entry.units,
      new Date().toISOString(),
    );
}

export function getUsage(sqlite: Database.Database, provider: string, unitType?: UsageUnit): number {
  const row = sqlite
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN status = 'reconciled'
          THEN COALESCE(actual_units, estimated_units, units)
          ELSE COALESCE(estimated_units, units) END), 0) AS total
       FROM usage_ledger WHERE provider = ? ${unitType ? "AND unit_type = ?" : ""}`,
    )
    .get(...(unitType ? [provider, unitType] : [provider])) as { total: number };
  return Number(row.total) || 0;
}

export function checkLimit(
  sqlite: Database.Database,
  provider: string,
  limit: number,
  unitType: UsageUnit = "request",
): boolean {
  return getUsage(sqlite, provider, unitType) < limit;
}

function limitErrors(
  sqlite: Database.Database,
  input: ReservationInput,
  accountScope: string,
  limit: UnitLimit,
  now: Date,
): string | null {
  const maximums: Array<{ name: string; cap: number; used: number }> = [];
  const allowance = limit.monthly ?? limit.allowance;
  if (allowance !== undefined) {
    maximums.push({
      name: "allowance",
      cap: allowance,
      used: usedUnits(sqlite, {
        provider: input.provider,
        accountScope,
        unitType: input.unitType,
        since: windowStart(now, "month"),
      }),
    });
  }
  if (limit.daily !== undefined) {
    maximums.push({
      name: "daily",
      cap: limit.daily,
      used: usedUnits(sqlite, {
        provider: input.provider,
        accountScope,
        unitType: input.unitType,
        since: windowStart(now, "day"),
      }),
    });
  }
  if (limit.hourly !== undefined) {
    maximums.push({
      name: "hourly",
      cap: limit.hourly,
      used: usedUnits(sqlite, {
        provider: input.provider,
        accountScope,
        unitType: input.unitType,
        since: windowStart(now, "hour"),
      }),
    });
  }
  if (limit.perRun !== undefined && input.runId) {
    maximums.push({
      name: "run",
      cap: limit.perRun,
      used: usedUnits(sqlite, {
        provider: input.provider,
        accountScope,
        unitType: input.unitType,
        runId: input.runId,
      }),
    });
  }
  const reserve = limit.safetyReserve ?? 0;
  for (const maximum of maximums) {
    if (maximum.used + input.maxUnits + reserve > maximum.cap) {
      return maximum.name;
    }
  }
  return null;
}

export function reserveUsage(sqlite: Database.Database, input: ReservationInput): ReservationResult {
  if (!input.reservationKey || input.maxUnits <= 0 || !Number.isFinite(input.maxUnits)) {
    return { ok: false, code: "INVALID_RESERVATION", message: "The usage reservation is invalid." };
  }
  const now = input.now ?? new Date();
  const accountScope = input.accountScope ?? input.provider;
  const transaction = sqlite.transaction((): ReservationResult => {
    const existing = sqlite
      .prepare("SELECT * FROM usage_ledger WHERE reservation_key = ?")
      .get(input.reservationKey) as Record<string, unknown> | undefined;
    if (existing) {
      return {
        ok: true,
        reservation: {
          id: String(existing.id),
          reservationKey: input.reservationKey,
          provider: String(existing.provider),
          operation: String(existing.operation),
          unitType: existing.unit_type as UsageUnit,
          reservedUnits: Number(existing.estimated_units ?? existing.units),
          status: String(existing.status),
        },
      };
    }
    const policy = getProviderPolicy(sqlite, input.workspaceId, input.provider);
    if (!policy) {
      return { ok: false, code: "UNKNOWN_PROVIDER", message: "The provider is not supported." };
    }
    const readiness = providerReadyForUnattended(policy, now);
    if (readiness) return { ok: false, code: "PROVIDER_NOT_READY", message: readiness };
    if (!policy.allowedOperations.includes(input.operation)) {
      return { ok: false, code: "OPERATION_NOT_ALLOWED", message: "This provider operation is not allowed." };
    }
    const limit = policy.limits[input.unitType];
    if (!limit) {
      return {
        ok: false,
        code: "BUDGET_NOT_CONFIGURED",
        message: `No ${input.unitType} budget is configured for this provider.`,
      };
    }
    const exceeded = limitErrors(sqlite, input, accountScope, limit, now);
    if (exceeded) {
      return {
        ok: false,
        code: "BUDGET_EXHAUSTED",
        message: `The ${exceeded} ${input.unitType} budget is exhausted.`,
      };
    }
    const id = crypto.randomUUID();
    sqlite
      .prepare(
        `INSERT INTO usage_ledger
          (id, provider, units, estimated, created_at, workspace_id, account_scope, operation,
           unit_type, reservation_key, run_id, status, estimated_units, actual_units,
           policy_revision, updated_at)
         VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, 'reserved', ?, NULL, ?, ?)`,
      )
      .run(
        id,
        input.provider,
        input.maxUnits,
        nowIso(now),
        input.workspaceId,
        accountScope,
        input.operation,
        input.unitType,
        input.reservationKey,
        input.runId ?? null,
        input.maxUnits,
        policy.policyRevision,
        nowIso(now),
      );
    return {
      ok: true,
      reservation: {
        id,
        reservationKey: input.reservationKey,
        provider: input.provider,
        operation: input.operation,
        unitType: input.unitType,
        reservedUnits: input.maxUnits,
        status: "reserved",
      },
    };
  });
  return transaction.immediate();
}

export function reconcileUsage(
  sqlite: Database.Database,
  reservationKey: string,
  actualUnits: number | null,
): boolean {
  if (actualUnits !== null && (!Number.isFinite(actualUnits) || actualUnits < 0)) return false;
  const status = actualUnits === null ? "unknown" : "reconciled";
  const result = sqlite
    .prepare(
      `UPDATE usage_ledger SET status = ?, actual_units = ?, updated_at = ?
       WHERE reservation_key = ? AND status IN ('reserved', 'unknown')`,
    )
    .run(status, actualUnits, new Date().toISOString(), reservationKey);
  return result.changes > 0;
}

export function releaseUsage(sqlite: Database.Database, reservationKey: string): boolean {
  const result = sqlite
    .prepare(
      `UPDATE usage_ledger SET status = 'released', actual_units = 0, updated_at = ?
       WHERE reservation_key = ? AND status = 'reserved'`,
    )
    .run(new Date().toISOString(), reservationKey);
  return result.changes > 0;
}

export interface UsageSnapshot {
  monthUsed: number;
  maximum: number | null;
  remaining: number | null;
  reserved: number;
}

export function usageSnapshot(
  sqlite: Database.Database,
  workspaceId: string,
  provider: string,
  unitType: UsageUnit,
  now = new Date(),
): UsageSnapshot {
  const policy = getProviderPolicy(sqlite, workspaceId, provider);
  const limit = policy?.limits[unitType] ?? {};
  const maximum = limit.monthly ?? limit.allowance ?? null;
  const monthUsed = usedUnits(sqlite, {
    provider,
    accountScope: provider,
    unitType,
    since: windowStart(now, "month"),
  });
  const reserved = usedUnits(sqlite, {
    provider,
    accountScope: provider,
    unitType,
    since: windowStart(now, "month"),
  });
  return {
    monthUsed,
    maximum,
    remaining: maximum === null ? null : Math.max(0, maximum - monthUsed - (limit.safetyReserve ?? 0)),
    reserved,
  };
}

export function getCachedResult<T>(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    provider: string;
    operation: string;
    cacheKey: string;
    policyRevision: number;
    now?: Date;
  },
): T | null {
  const row = sqlite
    .prepare(
      `SELECT result_json FROM provider_cache
       WHERE workspace_id = ? AND provider = ? AND operation = ? AND cache_key = ?
         AND policy_revision = ? AND expires_at > ?`,
    )
    .get(
      input.workspaceId,
      input.provider,
      input.operation,
      input.cacheKey,
      input.policyRevision,
      (input.now ?? new Date()).toISOString(),
    ) as { result_json: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.result_json) as T;
  } catch {
    return null;
  }
}

export function setCachedResult(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    provider: string;
    operation: string;
    cacheKey: string;
    policyRevision: number;
    result: unknown;
    ttlMs: number;
    now?: Date;
  },
): void {
  const now = input.now ?? new Date();
  sqlite
    .prepare(
      `INSERT INTO provider_cache
        (workspace_id, provider, operation, cache_key, result_json, policy_revision, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id, provider, operation, cache_key) DO UPDATE SET
         result_json = excluded.result_json, policy_revision = excluded.policy_revision,
         expires_at = excluded.expires_at, created_at = excluded.created_at`,
    )
    .run(
      input.workspaceId,
      input.provider,
      input.operation,
      input.cacheKey,
      JSON.stringify(input.result),
      input.policyRevision,
      new Date(now.getTime() + input.ttlMs).toISOString(),
      now.toISOString(),
    );
}
