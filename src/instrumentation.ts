import { errorSummary, logError } from "@/lib/logging";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.PR_DISABLE_EMBEDDED_WORKER === "1") return;
  const globalState = globalThis as typeof globalThis & {
    __prospectRadarWorker?: Promise<unknown>;
  };
  if (globalState.__prospectRadarWorker) return;
  globalState.__prospectRadarWorker = (async () => {
    const { startWorker } = await import("@/jobs/worker");
    return startWorker({ pollMs: 750 });
  })().catch((error) => {
    logError("Embedded worker failed to start", errorSummary(error));
  });
}
