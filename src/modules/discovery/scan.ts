import crypto from "node:crypto";
import type Database from "better-sqlite3";
import {
  createRun,
  enqueueJob,
  getRun,
  type DurableJob,
  type RunSummary,
} from "@/jobs/store";
import { discoverConnector } from "@/integrations/gateway";
import { createGatewaySend } from "@/integrations/provider-http";
import { exaAdapterFactory, type ExaAdapter } from "@/integrations/exa";
import { serpApiAdapterFactory, type SerpApiAdapter } from "@/integrations/serpapi";
import { fetchPublicBoard, type JobBoardResult } from "@/integrations/job-boards";
import { ProviderError, type BudgetGuard, type SourceObservationDraft } from "@/integrations/provider-types";
import { getCachedResult, reconcileUsage, reserveUsage, setCachedResult } from "@/integrations/usage";
import {
  getProviderPolicy,
  listProviderPolicies,
  providerReadyForUnattended,
} from "@/modules/discovery/settings";
import { buildSearchPlan, type SearchPlan } from "@/modules/discovery/planner";
import { getProfile, listConfirmedFacts } from "@/modules/profile";
import { getTrack } from "@/modules/tracks";
import {
  recordSourceVerification,
  upsertOpportunity,
} from "@/modules/opportunities";
import { assessCareerOpportunity, persistAssessment } from "@/modules/qualification";

export class ScanSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScanSetupError";
  }
}

export interface ScanDependencies {
  exa?: ExaAdapter;
  serpapi?: SerpApiAdapter;
  fetchBoard?: typeof fetchPublicBoard;
  resolveConnector?: typeof discoverConnector;
  now?: () => Date;
}

export interface ScanQueueInput {
  idempotencyKey?: string;
}

export interface ScanQueueResult {
  runId: string;
  jobId: string;
  existing: boolean;
  summary: RunSummary;
}

function runForJob(sqlite: Database.Database, jobId: string): string | null {
  const row = sqlite
    .prepare("SELECT run_id FROM run_jobs WHERE job_id = ? LIMIT 1")
    .get(jobId) as { run_id: string } | undefined;
  return row?.run_id ?? null;
}

export function queueCareerScan(
  sqlite: Database.Database,
  workspaceId: string,
  input: ScanQueueInput = {},
): ScanQueueResult {
  const track = getTrack(sqlite, workspaceId, "career");
  if (!track || !track.active) {
    throw new ScanSetupError("Activate a Career track before starting a scan.");
  }
  const profile = getProfile(sqlite, workspaceId);
  const facts = profile ? listConfirmedFacts(sqlite, profile.id) : [];
  const planFacts = facts.map((fact) => {
    const row = fact as Record<string, unknown>;
    return {
      type: typeof row.type === "string" ? row.type : undefined,
      key: typeof row.key === "string" ? row.key : undefined,
      value_json: typeof row.value_json === "string" ? row.value_json : undefined,
    };
  });
  const plan = buildSearchPlan([{ id: track.id, type: track.type, preferences: track.preferences }], planFacts)[0];
  if (!plan || plan.queries.length === 0) {
    throw new ScanSetupError(
      "Confirm a role, skill, or title in your profile or add a role preference before scanning.",
    );
  }
  let sources = plan.sources.filter((source) => {
    if (source !== "publicboards") return true;
    return plan.boards.length > 0;
  });
  if (sources.length === 0) {
    const eligible = listProviderPolicies(sqlite, workspaceId)
      .filter(
        (policy) =>
          policy.provider !== "publicboards" &&
          policy.allowedOperations.includes("search") &&
          providerReadyForUnattended(policy) === null,
      )
      .map((policy) => policy.provider);
    sources = eligible;
  }
  sources = sources.filter((source) => {
    if (source === "publicboards") return true;
    const policy = getProviderPolicy(sqlite, workspaceId, source);
    return Boolean(
      policy &&
        policy.allowedOperations.includes("search") &&
        providerReadyForUnattended(policy) === null,
    );
  });
  if (sources.length === 0) {
    throw new ScanSetupError("Verify a free-only discovery provider in Settings before scanning.");
  }
  if (plan.sources.includes("publicboards") && plan.boards.length === 0) {
    throw new ScanSetupError("Add a Greenhouse or Lever board before using public board search.");
  }
  const normalizedPlan: SearchPlan = { ...plan, sources };
  const keyPart = input.idempotencyKey?.trim().slice(0, 100);
  const dedupeKey = `scan:${workspaceId}:${track.id}:${keyPart ?? crypto.randomUUID()}`;
  const transaction = sqlite.transaction((): ScanQueueResult => {
    const queued = enqueueJob(sqlite, {
      workspaceId,
      kind: "career.scan",
      payload: { trackId: track.id, plan: normalizedPlan },
      dedupeKey,
    });
    const existingRun = queued.created ? null : runForJob(sqlite, queued.job.id);
    const runId = existingRun ?? createRun(sqlite, { workspaceId, kind: "career.scan", jobIds: [queued.job.id] });
    const summary = getRun(sqlite, workspaceId, runId);
    if (!summary) throw new ScanSetupError("The scan could not be queued.");
    return { runId, jobId: queued.job.id, existing: Boolean(existingRun), summary };
  });
  return transaction.immediate();
}

function messageFor(error: unknown): string {
  if (error instanceof ProviderError) return error.message;
  if (error instanceof Error && /^(The|That|No|This|Provider)/.test(error.message)) return error.message;
  return "The source could not be searched safely.";
}

function budgetFor(
  sqlite: Database.Database,
  job: DurableJob,
  runId: string,
  attempt: number,
  provider: string,
): BudgetGuard {
  const reservationKeys = new Map<string, string>();
  return {
    reserve(key, operation, maximum) {
      const reservationKey = `${job.workspaceId}:${job.id}:${attempt}:${provider}:${key}`;
      reservationKeys.set(key, reservationKey);
      const result = reserveUsage(sqlite, {
        workspaceId: job.workspaceId,
        provider,
        operation,
        unitType: "request",
        maxUnits: maximum,
        reservationKey,
        runId,
      });
      if (!result.ok) throw new ProviderError("BUDGET_EXHAUSTED", result.message);
    },
    reconcile(key, actual) {
      const reservationKey = reservationKeys.get(key);
      if (reservationKey) reconcileUsage(sqlite, reservationKey, actual);
    },
  };
}

function getStep(
  sqlite: Database.Database,
  runId: string,
  key: string,
): { status: string; checkpoint: Record<string, unknown> } | null {
  const row = sqlite
    .prepare("SELECT status, checkpoint_json FROM run_steps WHERE run_id = ? AND step_key = ?")
    .get(runId, key) as { status: string; checkpoint_json: string } | undefined;
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.checkpoint_json) as unknown;
    return {
      status: row.status,
      checkpoint: parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {},
    };
  } catch {
    return { status: row.status, checkpoint: {} };
  }
}

function saveStep(
  sqlite: Database.Database,
  runId: string,
  key: string,
  status: string,
  checkpoint: Record<string, unknown>,
): void {
  sqlite
    .prepare(
      `INSERT INTO run_steps (run_id, step_key, status, checkpoint_json, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(run_id, step_key) DO UPDATE SET status = excluded.status,
         checkpoint_json = excluded.checkpoint_json, updated_at = excluded.updated_at`,
    )
    .run(runId, key, status, JSON.stringify(checkpoint), new Date().toISOString());
}

function cacheKey(parts: unknown[]): string {
  return crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

function sourceFromExa(result: {
  id: string;
  title: string;
  url: string;
  excerpt: string;
  publishedAt: string | null;
}): SourceObservationDraft {
  return {
    provider: "exa",
    sourceUrl: result.url,
    canonicalUrl: result.url,
    externalId: result.id,
    title: result.title,
    excerpt: result.excerpt,
    description: result.excerpt,
    observedAt: new Date().toISOString(),
    publishedAt: result.publishedAt,
    availability: "unknown",
    primarySource: true,
  };
}

function sourceFromSerpApi(result: {
  id: string;
  title: string;
  link: string;
  applicationLink: string;
  company: string;
  location: string;
  snippet: string;
  postedAt: string | null;
}): SourceObservationDraft {
  return {
    provider: "serpapi",
    sourceUrl: result.link,
    canonicalUrl: result.link,
    applicationUrl: result.applicationLink,
    externalId: result.id,
    title: result.title,
    organization: result.company,
    excerpt: result.snippet,
    description: result.snippet,
    location: result.location,
    observedAt: new Date().toISOString(),
    publishedAt: result.postedAt,
    availability: "unknown",
    primarySource: true,
  };
}

function sourceFromBoard(result: JobBoardResult): SourceObservationDraft {
  return {
    provider: "publicboards",
    sourceUrl: result.url,
    canonicalUrl: result.url,
    applicationUrl: result.applicationUrl,
    externalId: result.id,
    title: result.title,
    organization: result.organization,
    excerpt: result.excerpt,
    description: result.description,
    location: result.location ?? null,
    observedAt: result.observedAt,
    publishedAt: result.publishedAt,
    availability: "open",
    primarySource: true,
    directRequest: true,
  };
}

function normalizeJob(
  sqlite: Database.Database,
  workspaceId: string,
  trackId: string,
  plan: SearchPlan,
  source: SourceObservationDraft,
  dependencies: ScanDependencies,
): { id: string; ambiguous: boolean } {
  const result = upsertOpportunity(sqlite, workspaceId, source);
  if (source.directRequest) {
    const observation = sqlite
      .prepare(
        `SELECT id FROM source_observations WHERE opportunity_id = ? AND provider = ? AND source_url = ? LIMIT 1`,
      )
      .get(result.id, source.provider, source.sourceUrl) as { id: string } | undefined;
    if (observation) recordSourceVerification(sqlite, workspaceId, result.id, observation.id, true);
  }
  const opportunity = sqlite
    .prepare("SELECT * FROM opportunities WHERE id = ? AND workspace_id = ?")
    .get(result.id, workspaceId) as {
    title: string;
    description: string | null;
    location: string | null;
    work_mode: string | null;
    availability: "open" | "closed" | "unknown";
    published_at: string | null;
    compensation_json: string | null;
  };
  const track = getTrack(sqlite, workspaceId, "career");
  let compensation: unknown;
  try {
    compensation = opportunity.compensation_json ? JSON.parse(opportunity.compensation_json) : null;
  } catch {
    compensation = null;
  }
  const assessment = assessCareerOpportunity({
    title: opportunity.title,
    description: opportunity.description ?? "",
    location: opportunity.location,
    workMode: opportunity.work_mode,
    availability: opportunity.availability,
    compensation,
    publishedAt: opportunity.published_at,
    preferences: track?.preferences ?? {},
    weights: track?.scoringWeights ?? {},
    now: dependencies.now?.() ?? new Date(),
  });
  persistAssessment(sqlite, { workspaceId, opportunityId: result.id, trackId, result: assessment });
  void plan;
  return { id: result.id, ambiguous: result.ambiguous };
}

export interface ScanExecution {
  status: "completed" | "partial" | "empty";
  sourcesSucceeded: number;
  sourcesFailed: number;
  opportunities: string[];
  errors: string[];
}

export async function processCareerScanJob(
  sqlite: Database.Database,
  job: DurableJob,
  dependencies: ScanDependencies = {},
): Promise<ScanExecution> {
  const plan = job.payload.plan as SearchPlan | undefined;
  const trackId = String(job.payload.trackId ?? "");
  const runId = runForJob(sqlite, job.id) ?? job.id;
  const attempt = Math.max(1, job.attempts);
  if (!plan || !Array.isArray(plan.queries) || !Array.isArray(plan.sources) || !trackId) {
    throw new ScanSetupError("The scan job does not contain a valid plan.");
  }
  const errors: string[] = [];
  const opportunities = new Set<string>();
  let sourcesSucceeded = 0;
  let sourcesFailed = 0;
  const now = dependencies.now?.() ?? new Date();
  const nowIso = now.toISOString();
  const resolveConnector = dependencies.resolveConnector ?? discoverConnector;
  const fetchBoard = dependencies.fetchBoard ?? fetchPublicBoard;

  for (const source of plan.sources) {
    if (source === "publicboards") {
      let boardSucceeded = false;
      let boardFailed = false;
      for (const board of plan.boards) {
        const stepKey = `publicboards:${board.board}:${board.token}`;
        const saved = getStep(sqlite, runId, stepKey);
        if (saved?.status === "completed") {
          for (const id of Array.isArray(saved.checkpoint.opportunityIds) ? saved.checkpoint.opportunityIds : []) {
            if (typeof id === "string") opportunities.add(id);
          }
          boardSucceeded = true;
          continue;
        }
        saveStep(sqlite, runId, stepKey, "running", {});
        try {
          const results = await fetchBoard({
            board: board.board,
            token: board.token,
            source: "publicboards",
            now: dependencies.now,
          });
          const ids: string[] = [];
          for (const result of results) {
            const normalized = normalizeJob(
              sqlite,
              job.workspaceId,
              trackId,
              plan,
              sourceFromBoard(result),
              dependencies,
            );
            ids.push(normalized.id);
            opportunities.add(normalized.id);
            if (normalized.ambiguous) errors.push("A possible duplicate needs review.");
          }
          saveStep(sqlite, runId, stepKey, "completed", { opportunityIds: ids });
          boardSucceeded = true;
        } catch (error) {
          const message = messageFor(error);
          errors.push(message);
          saveStep(sqlite, runId, stepKey, "failed", { error: message });
          boardFailed = true;
        }
      }
      if (boardSucceeded) sourcesSucceeded += 1;
      if (boardFailed && !boardSucceeded) sourcesFailed += 1;
      continue;
    }

    const policy = getProviderPolicy(sqlite, job.workspaceId, source);
    const readiness = policy ? providerReadyForUnattended(policy, now) : "Unknown provider";
    if (!policy || readiness) {
      const message = readiness ?? "Unknown provider";
      errors.push(message);
      saveStep(sqlite, runId, `provider:${source}`, "failed", { error: message });
      sourcesFailed += 1;
      continue;
    }
    let adapter: ExaAdapter | SerpApiAdapter | null = null;
    if (source === "exa") {
      if (dependencies.exa) adapter = dependencies.exa;
      else {
        const connector = await resolveConnector("exa");
        if (connector.state !== "connected" || !connector.baseUrl) {
          errors.push(connector.reason ?? "Exa is not connected.");
          sourcesFailed += 1;
          saveStep(sqlite, runId, "provider:exa", "failed", {
            error: connector.reason ?? "Exa is not connected.",
          });
          continue;
        }
        const guard = budgetFor(sqlite, job, runId, attempt, "exa");
        adapter = exaAdapterFactory({
          available: true,
          send: createGatewaySend(
            { ...connector, baseUrl: connector.baseUrl } as typeof connector & { baseUrl: string },
          ),
          budget: guard,
          contextKey: `${job.id}:${attempt}`,
        });
      }
    } else if (source === "serpapi") {
      if (dependencies.serpapi) adapter = dependencies.serpapi;
      else {
        const connector = await resolveConnector("serpapi");
        if (connector.state !== "connected" || !connector.baseUrl) {
          errors.push(connector.reason ?? "SerpApi is not connected.");
          sourcesFailed += 1;
          saveStep(sqlite, runId, "provider:serpapi", "failed", {
            error: connector.reason ?? "SerpApi is not connected.",
          });
          continue;
        }
        const guard = budgetFor(sqlite, job, runId, attempt, "serpapi");
        adapter = serpApiAdapterFactory({
          available: true,
          send: createGatewaySend(
            { ...connector, baseUrl: connector.baseUrl } as typeof connector & { baseUrl: string },
          ),
          budget: guard,
          contextKey: `${job.id}:${attempt}`,
        });
      }
    } else {
      errors.push(`Unsupported scan source: ${source}`);
      sourcesFailed += 1;
      continue;
    }
    if (!adapter) {
      errors.push(`${source} is not available.`);
      sourcesFailed += 1;
      continue;
    }

    let sourceSucceeded = false;
    let sourceFailed = false;
    for (const query of plan.queries) {
      const stepKey = `${source}:${cacheKey([query])}`;
      const saved = getStep(sqlite, runId, stepKey);
      if (saved?.status === "completed") {
        for (const id of Array.isArray(saved.checkpoint.opportunityIds) ? saved.checkpoint.opportunityIds : []) {
          if (typeof id === "string") opportunities.add(id);
        }
        sourceSucceeded = true;
        continue;
      }
      const key = cacheKey([source, query, policy.policyRevision]);
      const cached = getCachedResult<{
        exa?: Array<{
          id: string;
          title: string;
          url: string;
          excerpt: string;
          publishedAt: string | null;
        }>;
        serpapi?: Array<{
          id: string;
          title: string;
          link: string;
          applicationLink: string;
          company: string;
          location: string;
          snippet: string;
          postedAt: string | null;
        }>;
      }>(sqlite, {
        workspaceId: job.workspaceId,
        provider: source,
        operation: "search",
        cacheKey: key,
        policyRevision: policy.policyRevision,
        now,
      });
      saveStep(sqlite, runId, stepKey, "running", { query });
      try {
        let drafts: SourceObservationDraft[];
        if (cached) {
          drafts =
            source === "exa"
              ? (cached.exa ?? []).map(sourceFromExa)
              : (cached.serpapi ?? []).map(sourceFromSerpApi);
        } else if (source === "exa") {
          const results = await (adapter as ExaAdapter).search(query, {
            contextKey: `${job.id}:${attempt}`,
          });
          drafts = results.map(sourceFromExa);
          setCachedResult(sqlite, {
            workspaceId: job.workspaceId,
            provider: source,
            operation: "search",
            cacheKey: key,
            policyRevision: policy.policyRevision,
            result: { exa: results },
            ttlMs: 15 * 60_000,
            now,
          });
        } else {
          const results = await (adapter as SerpApiAdapter).search(query, {
            pages: 2,
            contextKey: `${job.id}:${attempt}`,
          });
          drafts = results.map(sourceFromSerpApi);
          setCachedResult(sqlite, {
            workspaceId: job.workspaceId,
            provider: source,
            operation: "search",
            cacheKey: key,
            policyRevision: policy.policyRevision,
            result: { serpapi: results },
            ttlMs: 15 * 60_000,
            now,
          });
        }
        const ids: string[] = [];
        for (const draft of drafts) {
          const normalized = normalizeJob(
            sqlite,
            job.workspaceId,
            trackId,
            plan,
            { ...draft, observedAt: nowIso },
            dependencies,
          );
          ids.push(normalized.id);
          opportunities.add(normalized.id);
          if (normalized.ambiguous) errors.push("A possible duplicate needs review.");
        }
        saveStep(sqlite, runId, stepKey, "completed", { opportunityIds: ids });
        sourceSucceeded = true;
      } catch (error) {
        const message = messageFor(error);
        errors.push(message);
        saveStep(sqlite, runId, stepKey, "failed", { error: message });
        sourceFailed = true;
      }
    }
    if (sourceSucceeded) sourcesSucceeded += 1;
    if (sourceFailed && !sourceSucceeded) sourcesFailed += 1;
  }

  if (sourcesFailed > 0 && sourcesSucceeded === 0) {
    throw new ProviderError(
      "PROVIDER_UNAVAILABLE",
      errors[0] ?? "No eligible provider could complete the scan.",
    );
  }
  const status = errors.length > 0 ? "partial" : opportunities.size === 0 ? "empty" : "completed";
  saveStep(sqlite, runId, "summary", "completed", {
    status,
    sourcesSucceeded,
    sourcesFailed,
    opportunityCount: opportunities.size,
    errors,
  });
  return {
    status,
    sourcesSucceeded,
    sourcesFailed,
    opportunities: [...opportunities],
    errors,
  };
}

export function getScanSteps(
  sqlite: Database.Database,
  workspaceId: string,
  runId: string,
): Array<{ key: string; status: string; checkpoint: Record<string, unknown>; updatedAt: string }> {
  const run = sqlite
    .prepare("SELECT id FROM runs WHERE id = ? AND workspace_id = ?")
    .get(runId, workspaceId);
  if (!run) return [];
  const rows = sqlite
    .prepare("SELECT step_key, status, checkpoint_json, updated_at FROM run_steps WHERE run_id = ? ORDER BY updated_at, step_key")
    .all(runId) as Array<{ step_key: string; status: string; checkpoint_json: string; updated_at: string }>;
  return rows.map((row) => {
    let checkpoint: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(row.checkpoint_json) as unknown;
      if (parsed && typeof parsed === "object") checkpoint = parsed as Record<string, unknown>;
    } catch {
      checkpoint = {};
    }
    return { key: row.step_key, status: row.status, checkpoint, updatedAt: row.updated_at };
  });
}

export function lastCareerScan(sqlite: Database.Database, workspaceId: string): RunSummary | null {
  const row = sqlite
    .prepare("SELECT id FROM runs WHERE workspace_id = ? AND kind = 'career.scan' ORDER BY created_at DESC LIMIT 1")
    .get(workspaceId) as { id: string } | undefined;
  return row ? getRun(sqlite, workspaceId, row.id) : null;
}


