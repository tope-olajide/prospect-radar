import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  createPostgresPool,
  withPostgresTransaction,
  type PostgresTenantContext,
} from "@/db/postgres/pool";
import {
  isPostgresStagingDiscoveryEnabled,
  isPostgresStagingScheduledDiscoveryEnabled,
  isPostgresStagingWorkerEnabled,
  postgresStagingWorkerPollMs,
  requirePostgresStagingWorkerDatabaseUrl,
} from "@/db/postgres/config";
import { errorSummary, logError } from "@/lib/logging";
import { logEvent } from "@/lib/structured-log";
import { purgeExpiredAuthState } from "@/modules/auth/retention";
import {
  claimNextStagingJob,
  claimStagingJob,
  completeStagingJob,
  failClaimedJobAsWorker,
  failStagingJob,
  retryStagingJob,
  type StagingJobClaim,
} from "./postgres";
import { SCHEDULED_DISCOVERY_KIND } from "./postgres-schedules";
import {
  readTavilyCaps,
  runPostgresTavilyDiscovery,
} from "@/modules/discovery/postgres";
import {
  discoverSpriteConnector,
  spriteConnectorsEnabled,
  type ConnectorDiscoverer,
} from "@/integrations/sprite-connectors";
import {
  dispatchStagingOutbox,
  type StagingNotificationAdapter,
  type StagingTestSinkOptions,
} from "@/modules/notifications/postgres-dispatch";
import { recordWorkerHeartbeat } from "@/modules/operations/postgres-health";

const MAX_RETRY_DELAY_MS = 15 * 60 * 1000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TENANT_PAYLOAD_KEY =
  /^(workspace_?id|tenant_?id|owner_?user_?id|user_?id|actor_?id|workspace|tenant)$/i;

export class StagingWorkerPermanentError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "StagingWorkerPermanentError";
  }
}

export type StagingWorkerOutcome = "empty" | "completed" | "retried" | "failed";

export type StagingWorkerTickResult = {
  outcome: StagingWorkerOutcome;
  jobId: string | null;
  kind?: string;
  code?: string;
  result?: unknown;
};

export interface StagingWorkerRunOptions {
  workerId?: string;
  leaseSeconds?: number;
  /** When set, the tick only claims inside this verified workspace. */
  tenant?: PostgresTenantContext;
  now?: () => Date;
  notificationAdapter?: StagingNotificationAdapter;
  testSink?: StagingTestSinkOptions | null;
  /** Test seam for Tavily discovery calls; production uses global fetch. */
  discoveryFetcher?: typeof fetch;
  /** Test seam for Sprite connector discovery. */
  connectorDiscoverer?: ConnectorDiscoverer;
}

export interface StagingWorkerHandle {
  workerId: string;
  tick(): Promise<StagingWorkerTickResult>;
  close(): Promise<void>;
}

function payloadContainsTenantKey(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(payloadContainsTenantKey);
  if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (TENANT_PAYLOAD_KEY.test(key)) return true;
      if (payloadContainsTenantKey(nested)) return true;
    }
  }
  return false;
}

function validateJobPayload(
  claim: StagingJobClaim,
  allowedKeys: readonly string[],
): Record<string, unknown> {
  const payload = claim.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new StagingWorkerPermanentError(
      "INVALID_PAYLOAD",
      "The job payload must be a JSON object.",
    );
  }
  if (payloadContainsTenantKey(payload)) {
    throw new StagingWorkerPermanentError(
      "TENANT_CONTEXT_IN_PAYLOAD",
      "Job payloads must not carry tenant identifiers; tenant context comes from the claimed job.",
    );
  }
  const record = payload as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!allowedKeys.includes(key)) {
      throw new StagingWorkerPermanentError(
        "INVALID_PAYLOAD",
        "The job payload contains an unsupported field.",
      );
    }
  }
  return record;
}

async function verifyOwnerMembership(
  pool: Pool,
  tenant: PostgresTenantContext,
): Promise<boolean> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const owner = await client.query(
      `SELECT 1 FROM workspace_memberships
        WHERE workspace_id = $1 AND user_id = $2 AND role = 'owner'`,
      [tenant.workspaceId, tenant.userId],
    );
    return Boolean(owner.rows[0]);
  });
}

async function summarizeDiscovery(
  client: PoolClient,
  workspaceId: string,
): Promise<{
  workspaceId: string;
  opportunities: number;
  profiles: number;
  tracks: number;
}> {
  const opportunities = await client.query<{ count: string }>(
    "SELECT COUNT(*)::text AS count FROM opportunities WHERE workspace_id = $1",
    [workspaceId],
  );
  const profiles = await client.query<{ count: string }>(
    "SELECT COUNT(*)::text AS count FROM profiles WHERE workspace_id = $1",
    [workspaceId],
  );
  const tracks = await client.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
       FROM tracks t JOIN profiles p ON p.id = t.profile_id
      WHERE p.workspace_id = $1`,
    [workspaceId],
  );
  return {
    workspaceId,
    opportunities: Number(opportunities.rows[0]?.count ?? 0) || 0,
    profiles: Number(profiles.rows[0]?.count ?? 0) || 0,
    tracks: Number(tracks.rows[0]?.count ?? 0) || 0,
  };
}

type HandlerOutcome =
  | { type: "complete"; result?: unknown }
  | { type: "retry"; code: string; message: string; delayMs: number }
  | { type: "fail"; code: string; message: string };

type DiscoveryExecutionSummary = {
  providerConfigured: boolean;
  providerCalls: number;
  queries: number;
  created: number;
  updated: number;
  skipped: number;
  budgetExhausted: boolean;
};

async function executeDiscovery(
  pool: Pool,
  tenant: PostgresTenantContext,
  claimId: string,
  options: StagingWorkerRunOptions,
): Promise<DiscoveryExecutionSummary> {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  let connectorBaseUrl: string | undefined;
  if (!apiKey) {
    if (spriteConnectorsEnabled()) {
      const connector = await discoverSpriteConnector("tavily", "search", {
        discover: options.connectorDiscoverer,
      });
      connectorBaseUrl = connector?.baseUrl;
    }
    if (!connectorBaseUrl) {
      // No provider credential means no external call; the job still reports
      // a summary so staging flag/schedule behaviour remains observable.
      return {
        providerConfigured: false,
        providerCalls: 0,
        queries: 0,
        created: 0,
        updated: 0,
        skipped: 0,
        budgetExhausted: false,
      };
    }
  }
  const caps = readTavilyCaps(process.env);
  if (!caps.ok) {
    throw new StagingWorkerPermanentError(caps.code, caps.message);
  }
  const execution = await runPostgresTavilyDiscovery(pool, tenant, {
    jobId: claimId,
    apiKey: apiKey || undefined,
    connectorBaseUrl,
    caps: caps.caps,
    fetchImpl: options.discoveryFetcher,
    now: options.now?.(),
  });
  return {
    providerConfigured: true,
    providerCalls: execution.providerCalls,
    queries: execution.queries,
    created: execution.created,
    updated: execution.updated,
    skipped: execution.skipped,
    budgetExhausted: execution.budgetExhausted,
  };
}

async function runManualDiscovery(
  pool: Pool,
  tenant: PostgresTenantContext,
  claimId: string,
  options: StagingWorkerRunOptions,
): Promise<HandlerOutcome> {
  if (!isPostgresStagingDiscoveryEnabled()) {
    throw new StagingWorkerPermanentError(
      "FEATURE_DISABLED",
      "Discovery jobs are disabled on this staging deployment.",
    );
  }
  const execution = await executeDiscovery(pool, tenant, claimId, options);
  const summary = await withPostgresTransaction(pool, tenant, (client) =>
    summarizeDiscovery(client, tenant.workspaceId),
  );
  return {
    type: "complete",
    result: {
      status: "completed",
      mode: "manual",
      provider: "tavily",
      ...execution,
      summary,
    },
  };
}

async function runScheduledDiscovery(
  pool: Pool,
  tenant: PostgresTenantContext,
  claimId: string,
  now: Date,
  options: StagingWorkerRunOptions,
): Promise<HandlerOutcome> {
  if (!isPostgresStagingScheduledDiscoveryEnabled()) {
    throw new StagingWorkerPermanentError(
      "FEATURE_DISABLED",
      "Scheduled discovery is disabled on this staging deployment.",
    );
  }
  const scheduleReady = await withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<{ enabled: boolean; consent: boolean }>(
      `SELECT enabled, consent
         FROM workspace_schedules
        WHERE workspace_id = $1 AND kind = $2`,
      [tenant.workspaceId, SCHEDULED_DISCOVERY_KIND],
    );
    const schedule = result.rows[0];
    return Boolean(schedule && schedule.enabled && schedule.consent);
  });
  if (!scheduleReady) {
    return {
      type: "fail",
      code: "SCHEDULE_DISABLED",
      message: "The workspace schedule is disabled or lacks consent.",
    };
  }
  const execution = await executeDiscovery(pool, tenant, claimId, options);
  return withPostgresTransaction(pool, tenant, async (client) => {
    const scheduleResult = await client.query<{
      enabled: boolean;
      consent: boolean;
      interval_seconds: number;
      revision: number;
    }>(
      `SELECT enabled, consent, interval_seconds, revision
         FROM workspace_schedules
        WHERE workspace_id = $1 AND kind = $2
        FOR UPDATE`,
      [tenant.workspaceId, SCHEDULED_DISCOVERY_KIND],
    );
    const schedule = scheduleResult.rows[0];
    if (!schedule || !schedule.enabled || !schedule.consent) {
      return {
        type: "fail",
        code: "SCHEDULE_DISABLED",
        message: "The workspace schedule is disabled or lacks consent.",
      } as const;
    }
    const summary = await summarizeDiscovery(client, tenant.workspaceId);
    const nextRunAt = new Date(now.getTime() + schedule.interval_seconds * 1000);
    await client.query(
      `UPDATE workspace_schedules
          SET last_run_at = $3, next_run_at = $4, updated_at = $3
        WHERE workspace_id = $1 AND kind = $2`,
      [
        tenant.workspaceId,
        SCHEDULED_DISCOVERY_KIND,
        now.toISOString(),
        nextRunAt.toISOString(),
      ],
    );
    const runAtIso = nextRunAt.toISOString();
    await client.query(
      `INSERT INTO jobs
         (id, workspace_id, owner_user_id, kind, payload_json, dedupe_key,
          state, available_at, attempts, max_attempts, created_at, updated_at,
          legacy_record_json)
       VALUES ($1, $2, $3, $4, '{}'::jsonb, $5, 'queued',
               $6::timestamptz, 0, 5, now(), now(), '{}'::jsonb)
       ON CONFLICT (workspace_id, dedupe_key) DO UPDATE
       SET owner_user_id = EXCLUDED.owner_user_id,
           payload_json = EXCLUDED.payload_json,
           state = 'queued',
           available_at = EXCLUDED.available_at,
           attempts = 0,
           max_attempts = EXCLUDED.max_attempts,
           lease_owner = NULL,
           lease_token = NULL,
           lease_until = NULL,
           result_json = NULL,
           last_error = NULL,
           last_error_code = NULL,
           started_at = NULL,
           finished_at = NULL,
           canceled_at = NULL,
           updated_at = now()
     WHERE jobs.state IN ('failed', 'canceled')`,
      [
        randomUUID(),
        tenant.workspaceId,
        tenant.userId,
        SCHEDULED_DISCOVERY_KIND,
        `${SCHEDULED_DISCOVERY_KIND}:${tenant.workspaceId}:${runAtIso}:r${schedule.revision}`,
        runAtIso,
      ],
    );
    return {
      type: "complete",
      result: {
        status: "completed",
        mode: "scheduled",
        provider: "tavily",
        ...execution,
        summary,
        nextRunAt: runAtIso,
      },
    } as const;
  });
}

async function runNotificationDispatch(
  pool: Pool,
  tenant: PostgresTenantContext,
  claim: StagingJobClaim,
  options: StagingWorkerRunOptions,
): Promise<HandlerOutcome> {
  const payload = validateJobPayload(claim, ["outboxId"]);
  const outboxId = payload.outboxId;
  if (typeof outboxId !== "string" || !UUID_PATTERN.test(outboxId)) {
    throw new StagingWorkerPermanentError(
      "INVALID_PAYLOAD",
      "The notification job must reference one outbox message.",
    );
  }
  const dispatched = await dispatchStagingOutbox(pool, tenant, outboxId, {
    now: options.now,
    adapter: options.notificationAdapter,
    testSink: options.testSink,
  });
  if (dispatched.status === "missing") {
    throw new StagingWorkerPermanentError(
      "OUTBOX_NOT_FOUND",
      "The notification outbox row does not belong to this workspace.",
    );
  }
  if (dispatched.retry) {
    return {
      type: "retry",
      code: "DELIVERY_RETRY",
      message: "The email delivery outcome was uncertain; retrying with the same key.",
      delayMs: dispatched.delayMs ?? 60_000,
    };
  }
  if (dispatched.status === "failed" || dispatched.status === "unknown") {
    return {
      type: "fail",
      code: `NOTIFICATION_${dispatched.status.toUpperCase()}`,
      message: "Notification delivery reached a terminal failure state.",
    };
  }
  return {
    type: "complete",
    result: {
      status: dispatched.status,
      deliveryMode: dispatched.deliveryMode ?? "mocked",
      providerMessageId: dispatched.providerMessageId,
      attempt: dispatched.attempt,
    },
  };
}

async function executeClaimedJob(
  pool: Pool,
  tenant: PostgresTenantContext,
  claim: StagingJobClaim,
  options: StagingWorkerRunOptions,
): Promise<HandlerOutcome> {
  if (claim.kind === "discovery.manual") {
    validateJobPayload(claim, []);
    return runManualDiscovery(pool, tenant, claim.id, options);
  }
  if (claim.kind === SCHEDULED_DISCOVERY_KIND) {
    validateJobPayload(claim, []);
    const now = options.now?.() ?? new Date();
    return runScheduledDiscovery(pool, tenant, claim.id, now, options);
  }
  if (claim.kind === "notification.dispatch") {
    return runNotificationDispatch(pool, tenant, claim, options);
  }
  throw new StagingWorkerPermanentError(
    "UNKNOWN_JOB_KIND",
    "No processor is installed for this job kind.",
  );
}

function retryBackoffMs(attempt: number): number {
  return Math.min(MAX_RETRY_DELAY_MS, 1000 * 5 ** Math.max(0, attempt - 1));
}

function safeFailure(error: unknown): { code: string; message: string; permanent: boolean } {
  if (error instanceof StagingWorkerPermanentError) {
    return { code: error.code, message: error.message, permanent: true };
  }
  const code =
    error &&
    typeof error === "object" &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string"
      ? ((error as { code: string }).code || "JOB_EXECUTION_FAILED").slice(0, 120)
      : "JOB_EXECUTION_FAILED";
  const permanent =
    error !== null &&
    typeof error === "object" &&
    (error as { permanent?: unknown }).permanent === true;
  return {
    code,
    message: "The background job failed before it could complete.",
    permanent,
  };
}

export async function runStagingWorkerTick(
  pool: Pool,
  options: StagingWorkerRunOptions = {},
): Promise<StagingWorkerTickResult> {
  const workerId = options.workerId?.trim() || `staging-worker-${process.pid}`;
  if (!options.tenant) {
    try {
      await recordWorkerHeartbeat(pool, workerId);
    } catch (error) {
      logError("PostgreSQL worker heartbeat failed", errorSummary(error));
    }
  }
  const claim = options.tenant
    ? await claimStagingJob(pool, {
        tenant: options.tenant,
        workerId,
        leaseSeconds: options.leaseSeconds,
      })
    : await claimNextStagingJob(pool, {
        workerId,
        leaseSeconds: options.leaseSeconds,
      });
  if (!claim) return { outcome: "empty", jobId: null };

  if (!claim.ownerUserId) {
    await failClaimedJobAsWorker(pool, {
      workerId,
      jobId: claim.id,
      leaseToken: claim.leaseToken,
      code: "INVALID_TENANT_CONTEXT",
      message: "The job has no verified workspace owner.",
    });
    return {
      outcome: "failed",
      jobId: claim.id,
      kind: claim.kind,
      code: "INVALID_TENANT_CONTEXT",
    };
  }
  const tenant: PostgresTenantContext = {
    workspaceId: claim.workspaceId,
    userId: claim.ownerUserId,
  };
  if (!(await verifyOwnerMembership(pool, tenant))) {
    await failClaimedJobAsWorker(pool, {
      workerId,
      jobId: claim.id,
      leaseToken: claim.leaseToken,
      code: "INVALID_TENANT_CONTEXT",
      message: "The job owner is no longer an owner of this workspace.",
    });
    return {
      outcome: "failed",
      jobId: claim.id,
      kind: claim.kind,
      code: "INVALID_TENANT_CONTEXT",
    };
  }

  let outcome: HandlerOutcome;
  try {
    outcome = await executeClaimedJob(pool, tenant, claim, options);
  } catch (error) {
    const failure = safeFailure(error);
    if (!failure.permanent && claim.attempts < claim.maxAttempts) {
      outcome = {
        type: "retry",
        code: failure.code,
        message: failure.message,
        delayMs: retryBackoffMs(claim.attempts),
      };
    } else {
      outcome = { type: "fail", code: failure.code, message: failure.message };
    }
  }

  if (outcome.type === "retry") {
    if (claim.attempts >= claim.maxAttempts) {
      const failed = await failStagingJob(pool, tenant, {
        jobId: claim.id,
        leaseToken: claim.leaseToken,
        code: "RETRY_LIMIT",
        message: "The job reached its bounded attempt limit.",
      });
      return {
        outcome: failed.updated || failed.state === "failed" ? "failed" : "failed",
        jobId: claim.id,
        kind: claim.kind,
        code: "RETRY_LIMIT",
      };
    }
    const retried = await retryStagingJob(pool, tenant, {
      jobId: claim.id,
      leaseToken: claim.leaseToken,
      code: outcome.code,
      message: outcome.message,
      delayMs: outcome.delayMs,
    });
    return {
      outcome: retried.updated ? "retried" : "failed",
      jobId: claim.id,
      kind: claim.kind,
      code: outcome.code,
    };
  }
  if (outcome.type === "fail") {
    const failed = await failStagingJob(pool, tenant, {
      jobId: claim.id,
      leaseToken: claim.leaseToken,
      code: outcome.code,
      message: outcome.message,
    });
    return {
      outcome: "failed",
      jobId: claim.id,
      kind: claim.kind,
      code: outcome.code,
      result: failed.updated ? undefined : { state: failed.state },
    };
  }
  const completed = await completeStagingJob(pool, tenant, {
    jobId: claim.id,
    leaseToken: claim.leaseToken,
    result: outcome.result,
  });
  return {
    outcome: completed.updated || completed.idempotent ? "completed" : "failed",
    jobId: claim.id,
    kind: claim.kind,
    result: outcome.result,
  };
}

export function startStagingWorker(
  options: StagingWorkerRunOptions & {
    pollMs?: number;
    pool?: Pool;
    connectionString?: string;
  } = {},
): StagingWorkerHandle {
  if (!isPostgresStagingWorkerEnabled()) {
    throw new Error("PostgreSQL staging worker is not enabled");
  }
  const ownsPool = !options.pool;
  const pool =
    options.pool ??
    createPostgresPool({
      connectionString:
        options.connectionString ?? requirePostgresStagingWorkerDatabaseUrl(),
      max: 2,
      schema:
        process.env.NODE_ENV === "test"
          ? process.env.POSTGRES_STAGING_TEST_SCHEMA
          : undefined,
    });
  const workerId = options.workerId?.trim() || `staging-worker-${process.pid}`;
  const pollMs = Math.max(50, options.pollMs ?? postgresStagingWorkerPollMs());
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let current: Promise<void> = Promise.resolve();
  let lastRetentionPurgeAt = 0;
  const retentionPurgeIntervalMs = 6 * 60 * 60 * 1000;

  const tick = () => {
    if (stopped) return;
    current = (async () => {
      try {
        const nowMs = Date.now();
        if (nowMs - lastRetentionPurgeAt >= retentionPurgeIntervalMs) {
          lastRetentionPurgeAt = nowMs;
          try {
            const purged = await purgeExpiredAuthState(pool);
            logEvent("postgres_auth_state_purged", { ...purged });
          } catch (error) {
            logError("PostgreSQL auth-state retention cleanup failed", errorSummary(error));
          }
        }
        const result = await runStagingWorkerTick(pool, {
          ...options,
          workerId,
        });
        if (!stopped) {
          timer = setTimeout(tick, result.outcome === "empty" ? pollMs : 0);
        }
      } catch (error) {
        logError("PostgreSQL staging worker loop error", errorSummary(error));
        if (!stopped) timer = setTimeout(tick, pollMs);
      }
    })();
  };
  timer = setTimeout(tick, 0);

  return {
    workerId,
    tick: () => runStagingWorkerTick(pool, { ...options, workerId }),
    async close() {
      stopped = true;
      if (timer) clearTimeout(timer);
      await current.catch(() => undefined);
      if (ownsPool) await pool.end();
    },
  };
}
