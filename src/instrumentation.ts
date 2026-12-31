import { errorSummary, logError } from "@/lib/logging";
import { isPostgresStagingWorkerEnabled } from "@/db/postgres/config";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.PR_DISABLE_EMBEDDED_WORKER === "1") return;
  const globalState = globalThis as typeof globalThis & {
    __prospectRadarWorker?: Promise<unknown>;
  };
  if (!isPostgresStagingWorkerEnabled()) return;
  if (globalState.__prospectRadarWorker) return;
  globalState.__prospectRadarWorker = (async () => {
    const { startStagingWorker } = await import("@/modules/jobs/postgres-worker");
    return startStagingWorker();
  })().catch((error) => {
    logError("PostgreSQL worker failed to start", errorSummary(error));
  });
}
