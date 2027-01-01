import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  withPostgresTransaction,
  type PostgresTenantContext,
} from "@/db/postgres/pool";
import { normalizeUrl } from "@/modules/opportunities/url";
import {
  buildSearchPlan,
  type PlanFact,
  type SearchPlan,
} from "./planner";
import { scoreOpportunityMatch } from "./scoring";

export const TAVILY_SEARCH_URL = "https://api.tavily.com/search";
export const TAVILY_CONNECTOR_HEADERS: Record<string, string> = {
  "X-Client-Name": "flyio-sprites",
  "X-Client-Source": "flyio-sprites",
};

type TavilyAuth =
  | { kind: "direct"; apiKey: string }
  | { kind: "connector"; baseUrl: string };

export interface TavilyCaps {
  dailyRequestCap: number;
  monthlyRequestCap: number;
  maxQueriesPerRun: number;
  maxResultsPerQuery: number;
}

export type TavilyCapsResult =
  | { ok: true; caps: TavilyCaps }
  | { ok: false; code: "BUDGET_NOT_CONFIGURED"; message: string };

function positiveInt(value: string | undefined, fallback?: number): number | null {
  if (value === undefined || value.trim() === "") return fallback ?? null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) return null;
  return parsed;
}

function boundedInt(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number | null {
  const parsed = positiveInt(value, fallback);
  if (parsed === null) return null;
  return Math.min(max, Math.max(min, parsed));
}

/**
 * Tavily spend is denied unless explicit per-workspace daily and monthly
 * request caps are configured. One search request consumes one request unit
 * in the usage ledger; the per-run query and result bounds keep each job small.
 */
export function readTavilyCaps(
  env: Record<string, string | undefined> = process.env,
): TavilyCapsResult {
  const daily = positiveInt(env.TAVILY_DAILY_REQUEST_CAP);
  const monthly = positiveInt(env.TAVILY_MONTHLY_REQUEST_CAP);
  const maxQueries = boundedInt(env.TAVILY_MAX_QUERIES_PER_RUN, 2, 1, 5);
  const maxResults = boundedInt(env.TAVILY_MAX_RESULTS_PER_QUERY, 5, 1, 10);
  if (!daily || !monthly || !maxQueries || !maxResults) {
    return {
      ok: false,
      code: "BUDGET_NOT_CONFIGURED",
      message:
        "Tavily daily and monthly request caps must be configured before live discovery runs.",
    };
  }
  return {
    ok: true,
    caps: {
      dailyRequestCap: daily,
      monthlyRequestCap: monthly,
      maxQueriesPerRun: maxQueries,
      maxResultsPerQuery: maxResults,
    },
  };
}

export class TavilyDiscoveryError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly permanent: boolean,
  ) {
    super(message);
    this.name = "TavilyDiscoveryError";
  }
}

export interface TavilySearchResult {
  title: string;
  url: string;
  excerpt: string;
  score: number | null;
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function parseTavilyResponse(payload: unknown, limit: number): TavilySearchResult[] {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
  const results = (payload as { results?: unknown }).results;
  if (!Array.isArray(results)) return [];
  const parsed: TavilySearchResult[] = [];
  for (const raw of results) {
    if (parsed.length >= limit) break;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const item = raw as Record<string, unknown>;
    const title = typeof item.title === "string" ? item.title.trim().slice(0, 300) : "";
    const rawUrl = typeof item.url === "string" ? item.url.trim() : "";
    if (!title || !rawUrl) continue;
    const url = normalizeUrl(rawUrl);
    if (!url) continue;
    const content = typeof item.content === "string" ? item.content.trim().slice(0, 1000) : "";
    const score =
      typeof item.score === "number" && Number.isFinite(item.score) ? item.score : null;
    parsed.push({ title, url, excerpt: content || title, score });
  }
  return parsed;
}

async function callTavily(
  fetchImpl: typeof fetch,
  auth: TavilyAuth,
  query: string,
  caps: TavilyCaps,
): Promise<TavilySearchResult[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const url =
      auth.kind === "direct"
        ? TAVILY_SEARCH_URL
        : `${auth.baseUrl.replace(/\/+$/, "")}/search`;
    const headers: Record<string, string> =
      auth.kind === "direct"
        ? {
            "Content-Type": "application/json",
            Authorization: `Bearer ${auth.apiKey}`,
          }
        : {
            "Content-Type": "application/json",
            ...TAVILY_CONNECTOR_HEADERS,
          };
    const response = await fetchImpl(url, {
      method: "POST",
      redirect: "error",
      headers,
      body: JSON.stringify({
        query,
        max_results: caps.maxResultsPerQuery,
        search_depth: "basic",
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const permanent = response.status === 401 || response.status === 403;
      throw new TavilyDiscoveryError(
        response.status === 429
          ? "RATE_LIMITED"
          : permanent
            ? "AUTHENTICATION_FAILED"
            : "PROVIDER_UNAVAILABLE",
        "The Tavily search did not complete.",
        permanent,
      );
    }
    return parseTavilyResponse(await response.json(), caps.maxResultsPerQuery);
  } catch (error) {
    if (error instanceof TavilyDiscoveryError) throw error;
    throw new TavilyDiscoveryError(
      controller.signal.aborted ? "TIMEOUT" : "PROVIDER_UNAVAILABLE",
      "The Tavily search could not be reached.",
      false,
    );
  } finally {
    clearTimeout(timer);
  }
}

type QueryPlan = { query: string; plan: SearchPlan };

async function loadQueries(
  client: PoolClient,
  workspaceId: string,
  maxQueries: number,
): Promise<QueryPlan[]> {
  const facts = await client.query<{
    type: string;
    key: string;
    value_json: unknown;
  }>(
    `SELECT type, key, value_json
       FROM profile_facts
      WHERE workspace_id = $1 AND status = 'confirmed'`,
    [workspaceId],
  );
  const tracks = await client.query<{
    id: string;
    type: string;
    preferences_json: unknown;
  }>(
    `SELECT id, type, preferences_json
       FROM tracks
      WHERE workspace_id = $1 AND active = true
      ORDER BY type`,
    [workspaceId],
  );
  const planFacts: PlanFact[] = facts.rows.map((row) => ({
    type: row.type,
    key: row.key,
    value: row.value_json,
  }));
  const plans = buildSearchPlan(
    tracks.rows.map((row) => ({
      id: row.id,
      type: row.type,
      preferences: asObject(row.preferences_json),
    })),
    planFacts,
  );
  const out: QueryPlan[] = [];
  const seen = new Set<string>();
  for (const plan of plans) {
    if (plan.sources.length > 0 && !plan.sources.includes("tavily")) continue;
    for (const query of plan.queries) {
      const key = query.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ query, plan });
      if (out.length >= maxQueries) return out;
    }
  }
  return out;
}

function periodStarts(now: Date): { day: Date; month: Date } {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  return {
    day: new Date(Date.UTC(year, month, day)),
    month: new Date(Date.UTC(year, month, 1)),
  };
}

async function usageSince(
  client: PoolClient,
  workspaceId: string,
  since: Date,
): Promise<number> {
  const result = await client.query<{ units: string }>(
    `SELECT COALESCE(SUM(CASE WHEN status = 'completed'
                 THEN COALESCE(actual_units, units) ELSE units END), 0)::text AS units
       FROM usage_ledger
      WHERE workspace_id = $1
        AND provider = 'tavily'
        AND unit_type = 'request'
        AND status IN ('completed', 'reserved')
        AND created_at >= $2`,
    [workspaceId, since.toISOString()],
  );
  return Number(result.rows[0]?.units ?? 0) || 0;
}

async function reserveRequest(
  pool: Pool,
  tenant: PostgresTenantContext,
  caps: TavilyCaps,
  reservationKey: string,
  now: Date,
  query: string,
): Promise<
  | { reserved: true; ledgerId: string }
  | { reserved: false; budgetExhausted: true }
> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const { day, month } = periodStarts(now);
    const [dailyUsed, monthlyUsed] = await Promise.all([
      usageSince(client, tenant.workspaceId, day),
      usageSince(client, tenant.workspaceId, month),
    ]);
    if (
      dailyUsed + 1 > caps.dailyRequestCap ||
      monthlyUsed + 1 > caps.monthlyRequestCap
    ) {
      return { reserved: false, budgetExhausted: true } as const;
    }
    const ledgerId = randomUUID();
    await client.query(
      `INSERT INTO usage_ledger
         (id, workspace_id, provider, account_scope, operation, unit_type,
          units, estimated, reservation_key, run_id, status, estimated_units,
          actual_units, policy_revision, created_at, updated_at,
          legacy_record_json)
       VALUES ($1, $2, 'tavily', 'workspace', 'search', 'request',
               1, 1, $3, NULL, 'reserved', 1, NULL, 1, $4, $4, $5::jsonb)`,
      [
        ledgerId,
        tenant.workspaceId,
        reservationKey,
        now.toISOString(),
        JSON.stringify({ query: query.slice(0, 200) }),
      ],
    );
    return { reserved: true, ledgerId } as const;
  });
}

async function settleReservation(
  pool: Pool,
  tenant: PostgresTenantContext,
  ledgerId: string,
  status: "completed" | "failed",
  actualUnits: number,
): Promise<void> {
  await withPostgresTransaction(pool, tenant, async (client) => {
    await client.query(
      `UPDATE usage_ledger
          SET status = $3, actual_units = $4, updated_at = now()
        WHERE workspace_id = $1 AND id = $2 AND status = 'reserved'`,
      [tenant.workspaceId, ledgerId, status, actualUnits],
    );
  });
}

async function persistResults(
  client: PoolClient,
  workspaceId: string,
  plan: SearchPlan,
  query: string,
  results: TavilySearchResult[],
  now: Date,
): Promise<{ created: number; updated: number; skipped: number }> {
  let created = 0;
  let updated = 0;
  let skipped = 0;
  const nowIso = now.toISOString();
  for (const result of results) {
    const match = scoreOpportunityMatch(
      { title: result.title, description: result.excerpt },
      plan.queries.length > 0 ? plan.queries : [query],
    );
    const existing = await client.query<{ id: string }>(
      `SELECT id FROM opportunities
        WHERE workspace_id = $1 AND (canonical_url = $2 OR url = $3)
        ORDER BY created_at
        LIMIT 1`,
      [workspaceId, result.url, result.url],
    );
    let opportunityId = existing.rows[0]?.id;
    if (opportunityId) {
      await client.query(
        `UPDATE opportunities
            SET updated_at = $2, score = $4, potential_fit = $5, explanation = $6
          WHERE workspace_id = $1 AND id = $3`,
        [workspaceId, nowIso, opportunityId, match.score, match.potentialFit, match.explanation],
      );
      updated += 1;
    } else {
      opportunityId = randomUUID();
      await client.query(
        `INSERT INTO opportunities
           (id, workspace_id, title, url, canonical_url, provider, source, type,
            description, status, stage, availability, potential_fit,
            score, explanation,
            first_seen_at, created_at, updated_at, version, legacy_record_json)
         VALUES ($1, $2, $3, $4, $5, 'tavily', 'tavily', $6,
                 $7, 'open', 'new', 'unknown', $8, $9, $10, $11, $11, $11, 1,
                 '{}'::jsonb)`,
        [
          opportunityId,
          workspaceId,
          result.title,
          result.url,
          result.url,
          plan.trackType,
          result.excerpt,
          match.potentialFit,
          match.score,
          match.explanation,
          nowIso,
        ],
      );
      created += 1;
    }
    const observation = await client.query(
      `INSERT INTO source_observations
         (id, workspace_id, opportunity_id, provider, source_url, canonical_url,
          excerpt, observed_at, verification_status, direct_request,
          legacy_record_json)
       VALUES ($1, $2, $3, 'tavily', $4, $5, $6, $7, 'unverified', false,
               '{}'::jsonb)
       ON CONFLICT (workspace_id, opportunity_id, provider, source_url)
       DO NOTHING`,
      [
        randomUUID(),
        workspaceId,
        opportunityId,
        result.url,
        result.url,
        result.excerpt,
        nowIso,
      ],
    );
    if (!observation.rowCount) skipped += 1;
    await client.query(
      `INSERT INTO opportunity_tracks
         (opportunity_id, track_id, workspace_id, assessment_json, score,
          priority, updated_at, legacy_record_json)
       VALUES ($1, $2, $3, $4::jsonb, $5, NULL, $6, '{}'::jsonb)
       ON CONFLICT (opportunity_id, track_id)
       DO UPDATE SET updated_at = EXCLUDED.updated_at`,
      [
        opportunityId,
        plan.trackId,
        workspaceId,
        JSON.stringify({
          provider: "tavily",
          query,
          sourceUrl: result.url,
        }),
        result.score,
        nowIso,
      ],
    );
  }
  return { created, updated, skipped };
}

export interface PostgresDiscoveryExecution {
  providerCalls: number;
  queries: number;
  created: number;
  updated: number;
  skipped: number;
  budgetExhausted: boolean;
}

export async function runPostgresTavilyDiscovery(
  pool: Pool,
  tenant: PostgresTenantContext,
  input: {
    jobId: string;
    apiKey?: string;
    connectorBaseUrl?: string;
    caps: TavilyCaps;
    fetchImpl?: typeof fetch;
    now?: Date;
  },
): Promise<PostgresDiscoveryExecution> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const now = input.now ?? new Date();
  const auth: TavilyAuth = input.apiKey
    ? { kind: "direct", apiKey: input.apiKey }
    : input.connectorBaseUrl
      ? { kind: "connector", baseUrl: input.connectorBaseUrl }
      : (() => {
          throw new TavilyDiscoveryError(
            "AUTHENTICATION_FAILED",
            "Tavily credential is not configured.",
            true,
          );
        })();
  const queries = await withPostgresTransaction(pool, tenant, (client) =>
    loadQueries(client, tenant.workspaceId, input.caps.maxQueriesPerRun),
  );
  const result: PostgresDiscoveryExecution = {
    providerCalls: 0,
    queries: queries.length,
    created: 0,
    updated: 0,
    skipped: 0,
    budgetExhausted: false,
  };
  for (let index = 0; index < queries.length; index += 1) {
    const entry = queries[index]!;
    const reservation = await reserveRequest(
      pool,
      tenant,
      input.caps,
      `${input.jobId}:${index}`,
      now,
      entry.query,
    );
    if (!reservation.reserved) {
      result.budgetExhausted = true;
      break;
    }
    let searchResults: TavilySearchResult[];
    try {
      searchResults = await callTavily(fetchImpl, auth, entry.query, input.caps);
    } catch (error) {
      await settleReservation(pool, tenant, reservation.ledgerId, "failed", 0).catch(
        () => undefined,
      );
      throw error;
    }
    result.providerCalls += 1;
    await withPostgresTransaction(pool, tenant, async (client) => {
      const settled = await client.query(
        `UPDATE usage_ledger
            SET status = 'completed', actual_units = 1, updated_at = now()
          WHERE workspace_id = $1 AND id = $2 AND status = 'reserved'`,
        [tenant.workspaceId, reservation.ledgerId],
      );
      if (!settled.rowCount) return;
      const persisted = await persistResults(
        client,
        tenant.workspaceId,
        entry.plan,
        entry.query,
        searchResults,
        now,
      );
      result.created += persisted.created;
      result.updated += persisted.updated;
      result.skipped += persisted.skipped;
    });
  }
  return result;
}
