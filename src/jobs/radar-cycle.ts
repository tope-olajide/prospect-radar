import { pathToFileURL } from "node:url";
import type Database from "better-sqlite3";
import { openDatabase, closeDatabase } from "@/db/client";
import { runtimeConfig, databaseFilePath } from "@/lib/config";
import { processNextJob, type DurableJobOutcome } from "@/jobs/worker";
import { queueTrackScan, ScanSetupError } from "@/modules/discovery/scan";
import { listTracksForWorkspace } from "@/modules/tracks";
import { getProfile } from "@/modules/profile";

const SCANNABLE_TRACKS = new Set(["career", "client", "project"]);

export interface RadarCycleOptions {
  workspaceId: string;
  automationName?: string;
  now?: Date;
  maxJobs?: number;
  drain?: () => Promise<DurableJobOutcome>;
}

export interface RadarCycleResult {
  status: "completed" | "skipped";
  localDate: string;
  queued: Array<{
    trackType: string;
    runId: string;
    jobId: string;
    existing: boolean;
  }>;
  skipped: Array<{ trackType: string; code: string }>;
  processed: number;
  outcomes: Record<DurableJobOutcome, number>;
}

function localDateKey(timezone: string, now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value])) as Record<string, string>;
  return `${values.year}-${values.month}-${values.day}`;
}

export function validateAutomationName(value: string): string {
  const name = value.trim();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/.test(name)) {
    throw new Error("The automation name must be 1-40 letters, digits, hyphens, or underscores.");
  }
  return name;
}

export async function runRadarCycle(
  sqlite: Database.Database,
  options: RadarCycleOptions,
): Promise<RadarCycleResult> {
  const now = options.now ?? new Date();
  const automationName = validateAutomationName(options.automationName ?? "daily");
  const maxJobs = Math.max(0, Math.min(50, options.maxJobs ?? 5));
  const profile = getProfile(sqlite, options.workspaceId);
  if (!profile) {
    return {
      status: "skipped",
      localDate: localDateKey("UTC", now),
      queued: [],
      skipped: [],
      processed: 0,
      outcomes: { empty: 0, completed: 0, retried: 0, failed: 0 },
    };
  }

  const localDate = localDateKey(profile.timezone || "UTC", now);
  const queued: RadarCycleResult["queued"] = [];
  const skipped: RadarCycleResult["skipped"] = [];
  const activeTracks = listTracksForWorkspace(sqlite, options.workspaceId).filter(
    (track) => track.active && SCANNABLE_TRACKS.has(track.type),
  );

  for (const track of activeTracks) {
    if (track.type === "growth") continue;
    try {
      const result = queueTrackScan(sqlite, options.workspaceId, track.type, {
        idempotencyKey: `automation:${automationName}:${localDate}`,
      });
      queued.push({
        trackType: track.type,
        runId: result.runId,
        jobId: result.jobId,
        existing: result.existing,
      });
    } catch (error) {
      skipped.push({
        trackType: track.type,
        code: error instanceof ScanSetupError ? "SETUP" : "QUEUE_FAILED",
      });
    }
  }

  const outcomes: RadarCycleResult["outcomes"] = {
    empty: 0,
    completed: 0,
    retried: 0,
    failed: 0,
  };
  let processed = 0;
  const drain = options.drain ?? (() => processNextJob(sqlite, { workerId: "radar-cycle" }));
  while (processed < maxJobs) {
    const outcome = await drain();
    outcomes[outcome] += 1;
    if (outcome === "empty") break;
    processed += 1;
  }

  return {
    status: "completed",
    localDate,
    queued,
    skipped,
    processed,
    outcomes,
  };
}

function parseArguments(argv: string[]): {
  workspaceId: string;
  automationName: string;
  maxJobs: number;
} | null {
  let workspaceId = "";
  let automationName = "daily";
  let maxJobs = 5;
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--workspace-id") workspaceId = argv[index + 1] ?? "";
    if (argv[index] === "--automation-name") automationName = argv[index + 1] ?? "";
    if (argv[index] === "--max-jobs") maxJobs = Number(argv[index + 1] ?? "5");
  }
  return workspaceId
    ? {
        workspaceId,
        automationName,
        maxJobs: Number.isFinite(maxJobs) ? Math.trunc(maxJobs) : 5,
      }
    : null;
}

async function main() {
  const input = parseArguments(process.argv.slice(2));
  if (!input) {
    console.error("Usage: radar-cycle.ts --workspace-id <id> [--automation-name radar-daily] [--max-jobs 5]");
    process.exitCode = 2;
    return;
  }
  const { sqlite } = openDatabase(databaseFilePath(runtimeConfig.PROSPECT_RADAR_DATA_DIR));
  try {
    const result = await runRadarCycle(sqlite, input);
    console.log(JSON.stringify(result));
    if (result.status === "skipped") process.exitCode = 1;
  } catch (error) {
    console.error("Radar cycle failed.", error instanceof Error ? error.name : "Unknown error");
    process.exitCode = 1;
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
