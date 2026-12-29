import type { FlyRuntimeConfig } from "@/integrations/fly/runtime";

export const DEFAULT_WORKER_COMMAND = "node dist/jobs/worker.js";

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
