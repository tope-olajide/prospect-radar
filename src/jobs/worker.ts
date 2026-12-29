import { pathToFileURL } from "node:url";
import type { FlyRuntimeConfig } from "@/integrations/fly/runtime";
import { runtimeConfig, databaseFilePath } from "@/lib/config";
import { openDatabase, closeDatabase } from "@/db/client";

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
}

export interface WorkerHandle {
  store: JobStore;
  close(): Promise<void>;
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
  // Job processing (durable claim, execution and completion) is scheduled
  // in its assigned vertical slice; this entry point opens the shared
  // durable database and stays alive until close.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const keepAlive = () => {
    timer = setTimeout(keepAlive, 1000);
  };
  keepAlive();
  const handle: WorkerHandle = {
    store,
    async close() {
      if (timer) clearTimeout(timer);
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
