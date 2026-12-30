import { pathToFileURL } from "node:url";
import type Database from "better-sqlite3";
import type { FlyRuntimeConfig } from "@/integrations/fly/runtime";
import { runtimeConfig, databaseFilePath } from "@/lib/config";
import { errorSummary, logError } from "@/lib/logging";
import { openDatabase, closeDatabase } from "@/db/client";
import {
  claimNextJob,
  completeJob,
  failJob,
  recordRunJobState,
  retryJob,
} from "@/jobs/store";
import { resolveBoxRoute, BoxGatewayError, type BoxClient } from "@/integrations/box";
import { recordBoxConnectionState } from "@/modules/box";
import { processBoxIndexJob } from "@/modules/evidence/indexer";
import { ParserError } from "@/modules/evidence/parsers";
import { OcrError } from "@/modules/evidence/ocr";
import { ProviderError } from "@/integrations/provider-types";
import {
  processCareerScanJob,
  processTrackScanJob,
  ScanSetupError,
  type ScanDependencies,
} from "@/modules/discovery/scan";
import { dispatchOutbox, type DispatchDependencies } from "@/modules/resend/dispatch";
import { getFollowup, recordActivity } from "@/modules/followups";
import { executeAgentRun } from "@/agent/runtime";
import {
  getSchedule,
  runBoundedDueWork,
  startScheduledWindow,
} from "@/modules/settings/schedules";

export const DEFAULT_WORKER_COMMAND = "tsx src/jobs/worker.ts";

export interface WorkerEntryPoint {
  name: "worker";
  command: string;
  durableDataDir: string;
}

export function getWorkerEntryPoint(config: FlyRuntimeConfig): WorkerEntryPoint {
  return {
    name: "worker",
    command: config.workerCommand,
    durableDataDir: config.durableDataDir,
  };
}

export interface ScanJob {
  id: string;
  type: string;
  workspaceId: string;
  status: "queued" | "running" | "completed" | "failed";
  progress: number;
  error?: string;
}

export interface JobRecord extends ScanJob {}

export class JobStore {
  constructor(private jobs: Map<string, JobRecord>) {}

  enqueue(input: { id: string; type: string; workspaceId: string }): JobRecord {
    const job: JobRecord = { ...input, status: "queued", progress: 0 };
    this.jobs.set(input.id, job);
    return job;
  }

  claim(): JobRecord | null {
    for (const job of this.jobs.values()) {
      if (job.status === "queued") {
        job.status = "running";
        job.progress = 1;
        return job;
      }
    }
    return null;
  }

  complete(id: string): void {
    const job = this.jobs.get(id);
    if (job) job.status = "completed";
  }

  fail(id: string, error: string): void {
    const job = this.jobs.get(id);
    if (job) { job.status = "failed"; job.error = error; }
  }

  get(id: string): JobRecord | undefined {
    return this.jobs.get(id);
  }

  list(): JobRecord[] {
    return [...this.jobs.values()];
  }
}

export function claimExpiredLeases(jobs: JobRecord[], now: number): string[] {
  const expired: string[] = [];
  for (const job of jobs) {
    if (job.status === "running" && job.progress < 100 && now > Date.now() + 60_000) {
      expired.push(job.id);
    }
  }
  return expired;
}

export interface WorkerStartOptions {
  dbPath?: string;
  config?: FlyRuntimeConfig;
  pollMs?: number;
  workerId?: string;
  resolveBox?: () => Promise<{ state: string; client: BoxClient | null; message: string }>;
  scanDependencies?: ScanDependencies;
  notificationDependencies?: DispatchDependencies;
}

export interface WorkerHandle {
  store: JobStore;
  close(): Promise<void>;
}

export type DurableJobOutcome = "empty" | "completed" | "retried" | "failed";

function jobFailureMessage(error: unknown): string {
  if (error instanceof BoxGatewayError) {
    return `${error.code}: ${error.message} (reference ${error.reference})`;
  }
  if (error instanceof ParserError || error instanceof OcrError) {
    return `${error.code}: ${error.message}`;
  }
  if (error instanceof ProviderError || error instanceof ScanSetupError) {
    return error.message;
  }
  if (error instanceof Error && /^(The|That|Box|This|File)/.test(error.message)) {
    return error.message;
  }
  return "The indexing job failed unexpectedly. Try again or contact the workspace owner.";
}

export async function processNextJob(
  sqlite: Database.Database,
  options: {
    workerId?: string;
    resolveBox?: WorkerStartOptions["resolveBox"];
    scanDependencies?: ScanDependencies;
    notificationDependencies?: DispatchDependencies;
  } = {},
): Promise<DurableJobOutcome> {
  const job = claimNextJob(sqlite, {
    workerId: options.workerId ?? `worker-${process.pid}`,
  });
  if (!job) return "empty";
  try {
    if (job.kind === "box.index") {
      const route = await (options.resolveBox ?? resolveBoxRoute)();
      if (!route.client || route.state !== "connected") {
        throw new Error(route.message);
      }
      await processBoxIndexJob(sqlite, route.client, {
        workspaceId: job.workspaceId,
        payload: job.payload,
      });
    } else if (job.kind === "career.scan") {
      await processCareerScanJob(sqlite, job, options.scanDependencies);
    } else if (job.kind === "client.scan" || job.kind === "project.scan") {
      await processTrackScanJob(sqlite, job, options.scanDependencies);
    } else if (job.kind === "followup.due") {
      const followupId = typeof job.payload.followupId === "string" ? job.payload.followupId : "";
      const followup = followupId ? getFollowup(sqlite, job.workspaceId, followupId) : null;
      if (
        followup &&
        followup.status === "open" &&
        !followup.suppressed &&
        !followup.contactDoNotContact &&
        new Date(followup.dueAt).getTime() <= Date.now()
      ) {
        recordActivity(sqlite, {
          workspaceId: job.workspaceId,
          opportunityId: followup.opportunityId,
          contactId: followup.contactId,
          type: "followup_due",
          text: `Follow-up is due: ${followup.reason} (saved in ${followup.timezone}).`,
          sourceAttribution: "scheduled_followup",
          actorSource: "due_worker",
          metadata: { followupId: followup.id, dueAt: followup.dueAt, timezone: followup.timezone },
        });
      }
    } else if (job.kind === "agent.execute") {
      const runId = typeof job.payload.runId === "string" ? job.payload.runId : "";
      if (!runId) throw new Error("The agent job does not contain a run reference.");
      const outcome = executeAgentRun(sqlite, job.workspaceId, runId);
      if (outcome.outcome === "paused") {
        retryJob(sqlite, job.id, outcome.detail, 30_000, job.leaseToken);
        recordRunJobState(sqlite, job.id);
        return "retried";
      }
    } else if (job.kind === "scheduled.tick") {
      const scheduleId = typeof job.payload.scheduleId === "string" ? job.payload.scheduleId : "";
      if (!scheduleId) throw new Error("The scheduled job does not contain a schedule reference.");
      const window = startScheduledWindow(sqlite, job.workspaceId, scheduleId);
      if (window.status === "disabled" || window.status === "duplicate") {
        completeJob(sqlite, job.id, job.leaseToken);
        recordRunJobState(sqlite, job.id);
        return "empty";
      }
      const result = runBoundedDueWork(sqlite, job.workspaceId, 20);
      sqlite
        .prepare(
          `UPDATE schedules SET lastResult = ?, lastRunAt = ? WHERE id = ? AND workspace_id = ?`,
        )
        .run(
          JSON.stringify({ status: "completed", ...result }),
          new Date().toISOString(),
          scheduleId,
          job.workspaceId,
        );
    } else if (job.kind === "notification.dispatch") {
      const outboxId = typeof job.payload.outboxId === "string" ? job.payload.outboxId : "";
      if (!outboxId) throw new Error("The notification job does not contain an outbox reference.");
      const result = await dispatchOutbox(sqlite, outboxId, options.notificationDependencies);
      if (result.retry) {
        retryJob(sqlite, job.id, "The email provider outcome was uncertain; retrying with the same key.", result.delayMs ?? 60_000, job.leaseToken);
        recordRunJobState(sqlite, job.id);
        return "retried";
      }
    } else {
      throw new Error(`No processor is installed for job type ${job.kind}.`);
    }
    completeJob(sqlite, job.id, job.leaseToken);
    recordRunJobState(sqlite, job.id);
    return "completed";
  } catch (error) {
    if (error instanceof BoxGatewayError && (error.code === "BOX_REAUTH" || error.code === "BOX_RESTRICTED")) {
      recordBoxConnectionState(
        sqlite,
        job.workspaceId,
        error.code === "BOX_REAUTH" ? "reauthorization" : "restricted",
        error.code,
      );
    }
    if (
      error instanceof BoxGatewayError &&
      error.retryable &&
      job.attempts < 3
    ) {
      retryJob(sqlite, job.id, jobFailureMessage(error), 1_000 * 2 ** (job.attempts - 1), job.leaseToken);
      recordRunJobState(sqlite, job.id);
      return "retried";
    }
    if (!(error instanceof BoxGatewayError || error instanceof ParserError || error instanceof OcrError || error instanceof ProviderError || error instanceof ScanSetupError)) {
      logError("Durable job failed", { jobId: job.id, kind: job.kind, ...errorSummary(error) });
    }
    failJob(sqlite, job.id, jobFailureMessage(error), job.leaseToken);
    recordRunJobState(sqlite, job.id);
    return "failed";
  }
}

export function resolveWorkerDbPath(options: WorkerStartOptions = {}): string {
  if (options.dbPath) return options.dbPath;
  if (options.config) return databaseFilePath(options.config.durableDataDir);
  return databaseFilePath(runtimeConfig.PROSPECT_RADAR_DATA_DIR);
}

export async function startWorker(options: WorkerStartOptions = {}): Promise<WorkerHandle> {
  const dbPath = resolveWorkerDbPath(options);
  const { sqlite } = openDatabase(dbPath);
  const store = new JobStore(new Map());
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let current: Promise<void> = Promise.resolve();
  const pollMs = Math.max(50, options.pollMs ?? 750);
  const tick = () => {
    if (stopped) return;
    current = (async () => {
      try {
        const outcome = await processNextJob(sqlite, options);
        if (!stopped) timer = setTimeout(tick, outcome === "empty" ? pollMs : 0);
      } catch (error) {
        logError("Worker loop error", errorSummary(error));
        if (!stopped) timer = setTimeout(tick, pollMs);
      }
    })();
  };
  timer = setTimeout(tick, 0);
  const handle: WorkerHandle = {
    store,
    async close() {
      stopped = true;
      if (timer) clearTimeout(timer);
      await current.catch(() => undefined);
      closeDatabase(sqlite);
    },
  };
  return handle;
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  return Boolean(entry) && import.meta.url === pathToFileURL(entry).href;
}

if (isDirectRun()) {
  void (async () => {
    const handle = await startWorker();
    const shutdown = () => {
      void handle.close();
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  })();
}
