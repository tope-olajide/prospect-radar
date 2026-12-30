import { pathToFileURL } from "node:url";
import { openDatabase, closeDatabase } from "@/db/client";
import { runtimeConfig, databaseFilePath } from "@/lib/config";
import { enqueueJob } from "@/jobs/store";
import { processNextJob } from "@/jobs/worker";
import { getSchedule, scheduleWindowKey } from "@/modules/settings/schedules";

export interface ScheduledWakeResult {
  status: "disabled" | "enqueued" | "empty";
  scheduleId?: string;
  jobId?: string;
}

export async function runScheduledWake(
  sqlite: ReturnType<typeof openDatabase>["sqlite"],
  workspaceId: string,
  scheduleId: string,
): Promise<ScheduledWakeResult> {
  const schedule = getSchedule(sqlite, workspaceId, scheduleId);
  if (!schedule || !schedule.enabled) return { status: "disabled", scheduleId };
  const windowKey = scheduleWindowKey(schedule);
  const { job } = enqueueJob(sqlite, {
    workspaceId,
    kind: "scheduled.tick",
    payload: { scheduleId },
    dedupeKey: `schedule:${scheduleId}:${windowKey}`,
  });
  const outcome = await processNextJob(sqlite, { workerId: "scheduled-wake" });
  return {
    status: outcome === "empty" ? "empty" : "enqueued",
    scheduleId,
    jobId: job.id,
  };
}

function parseArguments(argv: string[]): { scheduleId: string; workspaceId: string } | null {
  let scheduleId = "";
  let workspaceId = "";
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--schedule-id") scheduleId = argv[index + 1] ?? "";
    if (argv[index] === "--workspace-id") workspaceId = argv[index + 1] ?? "";
  }
  return scheduleId && workspaceId ? { scheduleId, workspaceId } : null;
}

async function main() {
  const input = parseArguments(process.argv.slice(2));
  if (!input) {
    console.error("Usage: scheduled.ts --workspace-id <id> --schedule-id <id>");
    process.exitCode = 2;
    return;
  }
  const { sqlite } = openDatabase(databaseFilePath(runtimeConfig.PROSPECT_RADAR_DATA_DIR));
  try {
    const result = await runScheduledWake(sqlite, input.workspaceId, input.scheduleId);
    console.log(JSON.stringify(result));
  } finally {
    closeDatabase(sqlite);
  }
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  return Boolean(entry) && import.meta.url === pathToFileURL(entry).href;
}

if (isDirectRun()) {
  void main();
}
