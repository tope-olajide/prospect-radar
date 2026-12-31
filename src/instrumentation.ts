import { errorSummary, logError } from "@/lib/logging";
import {
  isPostgresStagingEnabled,
  isPostgresStagingWorkerEnabled,
} from "@/db/postgres/config";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.PR_DISABLE_EMBEDDED_WORKER === "1") return;
  const globalState = globalThis as typeof globalThis & {
    __prospectRadarWorker?: Promise<unknown>;
  };
  if (isPostgresStagingEnabled()) {
    // Staging uses PostgreSQL claims only. Never run the SQLite queue in
    // parallel, and keep the Postgres background worker behind its own
    // default-off flag. Manual job triggers call one explicit tick instead.
    if (!isPostgresStagingWorkerEnabled()) return;
    if (globalState.__prospectRadarWorker) return;
    globalState.__prospectRadarWorker = (async () => {
      const { startStagingWorker } = await import("@/modules/jobs/postgres-worker");
      return startStagingWorker();
    })().catch((error) => {
      logError("PostgreSQL staging worker failed to start", errorSummary(error));
    });
    return;
  }
  if (globalState.__prospectRadarWorker) return;
  globalState.__prospectRadarWorker = (async () => {
    const { startWorker } = await import("@/jobs/worker");
    return startWorker({ pollMs: 750 });
  })().catch((error) => {
    logError("Embedded worker failed to start", errorSummary(error));
  });
}
