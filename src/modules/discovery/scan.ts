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
import { firecrawlAdapterFactory } from "@/integrations/firecrawl";
import { tavilyAdapterFactory } from "@/integrations/tavily";
import { geonodeAdapterFactory } from "@/integrations/geonode";
import { hyperbrowserAdapterFactory } from "@/integrations/hyperbrowser";
import { linkupAdapterFactory } from "@/integrations/linkup";
import { browserbaseAdapterFactory } from "@/integrations/browserbase";
import { clayAdapterFactory } from "@/integrations/clay";
import { parallelAdapterFactory } from "@/integrations/parallel";
import type { ConnectorAdapter, ProviderSearchResult } from "@/integrations/connector";
import { fetchPublicBoard, type JobBoardResult } from "@/integrations/job-boards";
import { ProviderError, type BudgetGuard, type SourceObservationDraft } from "@/integrations/provider-types";
import { getCachedResult, reconcileUsage, reserveUsage, setCachedResult } from "@/integrations/usage";
import { beginContribution, finishContribution } from "@/modules/discovery/contributions";
import { routeProvider } from "@/modules/discovery/router";
import { createBusinessSignal, extractPublicContact, listSignals } from "@/modules/signals";
import { isDirectBusinessRequest } from "@/modules/sources";
import { assessClientOpportunity, assessProjectOpportunity } from "@/modules/qualification";
import { extractProjectDetails } from "@/modules/opportunities/project-details";
import {
  getProviderPolicy,
  listProviderPolicies,
  providerReadyForUnattended,
} from "@/modules/discovery/settings";
import { buildSearchPlan, type SearchPlan } from "@/modules/discovery/planner";
import { getProfile, listConfirmedFacts } from "@/modules/profile";
import { errorSummary, logError } from "@/lib/logging";
import { getTrack } from "@/modules/tracks";
import {
  recordSourceVerification,
  upsertOpportunity,
} from "@/modules/opportunities";
import { assessCareerOpportunity, persistAssessment } from "@/modules/qualification";
import { queueEligibleAlert } from "@/modules/notifications/outbox";

export class ScanSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScanSetupError";
  }
}

export interface ScanDependencies {
  exa?: ExaAdapter;
  serpapi?: SerpApiAdapter;
  adapters?: Partial<Record<string, ConnectorAdapter>>;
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
  return queueTrackScan(sqlite, workspaceId, "career", input);
}

export function queueTrackScan(
  sqlite: Database.Database,
  workspaceId: string,
  trackType: "career" | "client" | "project",
  input: ScanQueueInput = {},
): ScanQueueResult {
  const label = trackType === "career" ? "Career" : trackType === "client" ? "Client Acquisition" : "Projects";
  const track = getTrack(sqlite, workspaceId, trackType);
  if (!track || !track.active) {
    throw new ScanSetupError(`Activate a ${label} track before starting a scan.`);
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
      trackType === "client"
        ? "Add a service, target industry, or customer type to the Client Acquisition track before scanning."
        : trackType === "project"
          ? "Add a project type or skill to the Projects track before scanning."
          : "Confirm a role, skill, or title in your profile or add a role preference before scanning.",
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
  const normalizedPlan: SearchPlan = { ...plan, trackType, sources };
  const keyPart = input.idempotencyKey?.trim().slice(0, 100);
  const dedupeKey = `scan:${workspaceId}:${track.id}:${keyPart ?? crypto.randomUUID()}`;
  const runKind = `${trackType}.scan`;
  const transaction = sqlite.transaction((): ScanQueueResult => {
    const queued = enqueueJob(sqlite, {
      workspaceId,
      kind: runKind,
      payload: { trackId: track.id, plan: normalizedPlan },
      dedupeKey,
    });
    const existingRun = queued.created ? null : runForJob(sqlite, queued.job.id);
    const runId = existingRun ?? createRun(sqlite, { workspaceId, kind: runKind, jobIds: [queued.job.id] });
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

function temporaryFailure(error: unknown): boolean {
  return (
    error instanceof ProviderError &&
    ["RATE_LIMITED", "TIMEOUT", "PROVIDER_UNAVAILABLE"].includes(error.code)
  );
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

function optionalAdapter(
  source: string,
  input: Parameters<typeof firecrawlAdapterFactory>[0],
): ConnectorAdapter | null {
  const factories: Record<string, (value: Parameters<typeof firecrawlAdapterFactory>[0]) => ConnectorAdapter | null> = {
    firecrawl: firecrawlAdapterFactory,
    tavily: tavilyAdapterFactory,
    geonode: geonodeAdapterFactory,
    hyperbrowser: hyperbrowserAdapterFactory,
    linkup: linkupAdapterFactory,
    browserbase: browserbaseAdapterFactory,
    clay: clayAdapterFactory,
    parallel: parallelAdapterFactory,
  };
  return factories[source]?.(input) ?? null;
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

function sourceFromProvider(result: ProviderSearchResult): SourceObservationDraft {
  return {
    provider: result.provider,
    sourceUrl: result.url,
    canonicalUrl: result.url,
    externalId: result.id,
    title: result.title,
    excerpt: result.excerpt,
    description: result.excerpt,
    organization: result.organization ?? null,
    location: result.location ?? null,
    observedAt: new Date().toISOString(),
    publishedAt: result.publishedAt,
    availability: "unknown",
    primarySource: false,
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
  const trackType: "career" | "client" | "project" =
    plan.trackType === "client" || plan.trackType === "project" ? plan.trackType : "career";
  const observedAt = source.observedAt || new Date().toISOString();
  const projectDetails =
    trackType === "project"
      ? extractProjectDetails(
          `${source.title}\n${source.description ?? source.excerpt}`,
          source.sourceUrl,
          observedAt,
        )
      : null;
  const directRequest =
    source.directRequest ||
    isDirectBusinessRequest(`${source.title} ${source.description ?? source.excerpt}`);
  const contact =
    trackType === "client"
      ? extractPublicContact(`${source.description ?? source.excerpt}`, source.sourceUrl)
      : null;
  const signalKind =
    trackType === "client" ? (directRequest ? "direct_request" : "inferred_need") : null;
  const deadlineAt = projectDetails?.deadlineAt ?? source.deadlineAt ?? null;
  const expired = deadlineAt ? Date.parse(deadlineAt) < Date.parse(observedAt) : false;
  const result = upsertOpportunity(sqlite, workspaceId, {
    ...source,
    trackType,
    deadlineAt,
    availability: expired ? "closed" : projectDetails?.deadlineAt ? "open" : source.availability,
    eligibility: projectDetails?.eligibility,
    deliverables: projectDetails?.deliverables,
    submissionRules: projectDetails?.submissionRules,
    signalKind,
    potentialFit: signalKind === "inferred_need",
    contact,
    compensation: projectDetails?.budgetProvenance ?? source.compensation,
  });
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
    deadline_at: string | null;
    compensation_json: string | null;
    eligibility_json: string | null;
    deliverables_json: string | null;
  };
  const track = getTrack(sqlite, workspaceId, trackType);
  let compensation: unknown;
  try {
    compensation = opportunity.compensation_json ? JSON.parse(opportunity.compensation_json) : null;
  } catch {
    compensation = null;
  }
  let eligibility: unknown = {};
  let deliverables: string[] = [];
  try {
    eligibility = opportunity.eligibility_json ? JSON.parse(opportunity.eligibility_json) : {};
    const parsedDeliverables = opportunity.deliverables_json
      ? (JSON.parse(opportunity.deliverables_json) as unknown)
      : [];
    deliverables = Array.isArray(parsedDeliverables)
      ? parsedDeliverables.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    eligibility = {};
  }
  const now = dependencies.now?.() ?? new Date();
  let assessment;
  if (trackType === "client") {
    const serviceFit = (Array.isArray(track?.preferences.services) ? track.preferences.services : [])
      .filter((service): service is string => typeof service === "string")
      .filter((service) => `${source.title} ${source.excerpt}`.toLowerCase().includes(service.toLowerCase()));
    const existingSignal = listSignals(sqlite, workspaceId, result.id).some(
      (signal) => signal.sourceUrl === source.sourceUrl,
    );
    if (!existingSignal) {
      createBusinessSignal(sqlite, workspaceId, {
        opportunityId: result.id,
        kind: signalKind ?? "inferred_need",
        title: source.title,
        excerpt: source.excerpt || source.description || source.title,
        sourceUrl: source.sourceUrl,
        observedAt,
        contact,
        serviceFit,
        discoveryQuestion:
          signalKind === "direct_request"
            ? "What delivery constraints did the published request state?"
            : `Does ${source.organization ?? "this organization"} currently need ${serviceFit[0] ?? "this service"}?`,
      });
    }
    assessment = assessClientOpportunity({
      title: opportunity.title,
      description: opportunity.description ?? "",
      excerpt: source.excerpt,
      organization: source.organization ?? null,
      location: opportunity.location,
      availability: opportunity.availability,
      signalKind,
      contact: null,
      publishedAt: opportunity.published_at,
      preferences: track?.preferences ?? {},
      weights: track?.scoringWeights ?? {},
      now,
    });
  } else if (trackType === "project") {
    assessment = assessProjectOpportunity({
      title: opportunity.title,
      description: opportunity.description ?? "",
      location: opportunity.location,
      availability: opportunity.availability,
      compensation,
      publishedAt: opportunity.published_at,
      deadlineAt: opportunity.deadline_at,
      eligibility,
      deliverables,
      preferences: track?.preferences ?? {},
      weights: track?.scoringWeights ?? {},
      now,
    });
  } else {
    assessment = assessCareerOpportunity({
      title: opportunity.title,
      description: opportunity.description ?? "",
      location: opportunity.location,
      workMode: opportunity.work_mode,
      availability: opportunity.availability,
      compensation,
      publishedAt: opportunity.published_at,
      preferences: track?.preferences ?? {},
      weights: track?.scoringWeights ?? {},
      now,
    });
  }
  persistAssessment(sqlite, { workspaceId, opportunityId: result.id, trackId, result: assessment });
  try {
    queueEligibleAlert(sqlite, { workspaceId, opportunityId: result.id, now });
  } catch (error) {
    logError("Notification eligibility evaluation failed", {
      workspaceId,
      opportunityId: result.id,
      ...errorSummary(error),
    });
  }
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
  return processTrackScanJob(sqlite, job, dependencies);
}

export async function processTrackScanJob(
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
  let fallbackFrom: string | null = null;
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
      const skippedContribution = beginContribution(sqlite, {
        workspaceId: job.workspaceId,
        runId,
        stepKey: `provider:${source}`,
        provider: source,
        operation: "search",
        decision: "skipped",
        reason: message,
        usageUnit: "request",
        estimatedUnits: 0,
      });
      finishContribution(sqlite, skippedContribution, {
        outcome: "skipped",
        actualUnits: 0,
        usageProvenance: "none",
      });
      sourcesFailed += 1;
      continue;
    }
    let adapter: ExaAdapter | SerpApiAdapter | ConnectorAdapter | null = null;
    const route = routeProvider({
      operation: "search",
      candidates: [
        {
          name: source,
          operations: policy.allowedOperations,
          verified: policy.verified,
          freeEligible: policy.freeOnly,
          allowanceRemaining: 1,
          enabled: policy.enabled,
          connectionState: policy.connectionState,
          expiresAt: policy.expiresAt,
          priority: policy.priority,
        },
      ],
      now,
    });
    if (!route.selected) {
      errors.push(route.reason);
      saveStep(sqlite, runId, `provider:${source}`, "skipped", { reason: route.reason, skipped: route.skipped });
      const skippedContribution = beginContribution(sqlite, {
        workspaceId: job.workspaceId,
        runId,
        stepKey: `provider:${source}`,
        provider: source,
        operation: "search",
        decision: "skipped",
        reason: route.reason,
        usageUnit: "request",
        estimatedUnits: 0,
      });
      finishContribution(sqlite, skippedContribution, {
        outcome: "skipped",
        actualUnits: 0,
        usageProvenance: "none",
      });
      sourcesFailed += 1;
      continue;
    }
    if (source === "exa" && dependencies.exa) {
      adapter = dependencies.exa;
    } else if (source === "serpapi" && dependencies.serpapi) {
      adapter = dependencies.serpapi;
    } else if (dependencies.adapters?.[source]) {
      adapter = dependencies.adapters[source] ?? null;
    } else if (["exa", "serpapi", ...Object.keys({
      firecrawl: true,
      tavily: true,
      geonode: true,
      hyperbrowser: true,
      linkup: true,
      browserbase: true,
      clay: true,
      parallel: true,
    })].includes(source)) {
      const connector = await resolveConnector(source);
      if (connector.state !== "connected" || !connector.baseUrl) {
        errors.push(connector.reason ?? `${source} is not connected.`);
        sourcesFailed += 1;
        saveStep(sqlite, runId, `provider:${source}`, "failed", {
          error: connector.reason ?? `${source} is not connected.`,
        });
        continue;
      }
      const guard = budgetFor(sqlite, job, runId, attempt, source);
      const base = {
        available: true,
        send: createGatewaySend(
          { ...connector, baseUrl: connector.baseUrl } as typeof connector & { baseUrl: string },
        ),
        budget: guard,
        contextKey: `${job.id}:${attempt}`,
      };
      adapter =
        source === "exa"
          ? exaAdapterFactory(base)
          : source === "serpapi"
            ? serpApiAdapterFactory(base)
            : optionalAdapter(source, base);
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
      const cached = getCachedResult<Record<string, unknown>>(sqlite, {
        workspaceId: job.workspaceId,
        provider: source,
        operation: "search",
        cacheKey: key,
        policyRevision: policy.policyRevision,
        now,
      });
      saveStep(sqlite, runId, stepKey, "running", { query, routeReason: route.reason });
      const routeDecision = fallbackFrom
        ? "fallback"
        : sourceFailed
          ? "fallback"
          : "selected";
      const routeReason = fallbackFrom
        ? `${route.reason} Fallback allowed after a temporary failure from ${fallbackFrom}.`
        : sourceFailed
          ? `${route.reason} Retry allowed after a temporary failure within this source.`
          : route.reason;
      const contributionId = beginContribution(sqlite, {
        workspaceId: job.workspaceId,
        runId,
        stepKey,
        provider: source,
        operation: "search",
        decision: routeDecision,
        reason: routeReason,
        usageUnit: "request",
        estimatedUnits: 1,
      });
      try {
        let drafts: SourceObservationDraft[];
        const cachedResults = cached?.[source];
        if (Array.isArray(cachedResults)) {
          drafts =
            source === "exa"
              ? (cachedResults as Parameters<typeof sourceFromExa>[0][]).map(sourceFromExa)
              : source === "serpapi"
                ? (cachedResults as Parameters<typeof sourceFromSerpApi>[0][]).map(sourceFromSerpApi)
                : (cachedResults as ProviderSearchResult[]).map(sourceFromProvider);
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
            result: { [source]: results },
            ttlMs: 15 * 60_000,
            now,
          });
        } else if (source === "serpapi") {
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
            result: { [source]: results },
            ttlMs: 15 * 60_000,
            now,
          });
        } else {
          const results = await (adapter as ConnectorAdapter).search(query, {
            maxResults: 5,
            contextKey: `${job.id}:${attempt}`,
          });
          drafts = results.map(sourceFromProvider);
          setCachedResult(sqlite, {
            workspaceId: job.workspaceId,
            provider: source,
            operation: "search",
            cacheKey: key,
            policyRevision: policy.policyRevision,
            result: { [source]: results },
            ttlMs: 15 * 60_000,
            now,
          });
        }
        const ids: string[] = [];
        const observationIds: string[] = [];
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
          const observation = sqlite
            .prepare(
              `SELECT id FROM source_observations
               WHERE opportunity_id = ? AND provider = ? AND source_url = ? LIMIT 1`,
            )
            .get(normalized.id, draft.provider, draft.sourceUrl) as { id: string } | undefined;
          if (observation) observationIds.push(observation.id);
          if (normalized.ambiguous) errors.push("A possible duplicate needs review.");
        }
        finishContribution(sqlite, contributionId, {
          outcome: "succeeded",
          opportunityIds: ids,
          observationIds,
          actualUnits: Array.isArray(cachedResults) ? 0 : 1,
          usageProvenance: Array.isArray(cachedResults) ? "cache" : "usage-ledger",
          cacheHit: Array.isArray(cachedResults),
        });
        saveStep(sqlite, runId, stepKey, "completed", { opportunityIds: ids, contributionId });
        sourceSucceeded = true;
      } catch (error) {
        const message = messageFor(error);
        errors.push(message);
        finishContribution(sqlite, contributionId, {
          outcome: "failed",
          usageProvenance: "usage-ledger",
          actualUnits: null,
          errorMessage: message,
        });
        saveStep(sqlite, runId, stepKey, "failed", { error: message, contributionId });
        sourceFailed = true;
        if (temporaryFailure(error)) {
          fallbackFrom = source;
          break;
        }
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
  return lastTrackScan(sqlite, workspaceId, "career");
}

export function lastTrackScan(
  sqlite: Database.Database,
  workspaceId: string,
  trackType: "career" | "client" | "project",
): RunSummary | null {
  const row = sqlite
    .prepare(
      "SELECT id FROM runs WHERE workspace_id = ? AND kind = ? ORDER BY created_at DESC LIMIT 1",
    )
    .get(workspaceId, `${trackType}.scan`) as { id: string } | undefined;
  return row ? getRun(sqlite, workspaceId, row.id) : null;
}


