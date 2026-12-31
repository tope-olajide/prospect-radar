import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  isPostgresStagingDiscoveryEnabled,
  isPostgresStagingScheduledDiscoveryEnabled,
  isPostgresStagingWorkerEnabled,
} from "@/db/postgres/config";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { hasValidStageCsrf, stageGuard, stageJson } from "@/lib/stage-http";
import { getStagingSessionFromRequest } from "@/lib/stage-session";
import {
  cancelStagingJob,
  enqueueStagingJob,
  listStagingJobs,
  StagingJobError,
} from "@/modules/jobs/postgres";
import { getStagingSchedule } from "@/modules/jobs/postgres-schedules";
import { runStagingWorkerTick } from "@/modules/jobs/postgres-worker";

export const dynamic = "force-dynamic";

const postSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("enqueue-manual"),
      dedupeKey: z.string().trim().min(1).max(240).optional(),
    })
    .strict(),
  z.object({ action: z.literal("run-tick") }).strict(),
  z.object({ action: z.literal("cancel"), jobId: z.string().uuid() }).strict(),
]);

export async function GET(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);

  const pool = getPostgresStagingPool();
  const [jobs, schedule] = await Promise.all([
    listStagingJobs(pool, session),
    getStagingSchedule(pool, session),
  ]);
  return stageJson({
    jobs,
    schedule,
    flags: {
      workerEnabled: isPostgresStagingWorkerEnabled(),
      discoveryEnabled: isPostgresStagingDiscoveryEnabled(),
      scheduledDiscoveryEnabled: isPostgresStagingScheduledDiscoveryEnabled(),
    },
  });
}

export async function POST(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);
  if (!hasValidStageCsrf(request)) return stageJson({ error: "Invalid CSRF" }, 403);

  const body = await request.json().catch(() => null);
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return stageJson({ error: "Check the job request and try again" }, 422);
  }
  const pool = getPostgresStagingPool();
  try {
    if (parsed.data.action === "enqueue-manual") {
      const result = await enqueueStagingJob(pool, session, {
        kind: "discovery.manual",
        payload: {},
        dedupeKey:
          parsed.data.dedupeKey ??
          `discovery.manual:${session.workspaceId}:${randomUUID()}`,
      });
      return stageJson(result, result.created ? 201 : 200);
    }
    if (parsed.data.action === "cancel") {
      const result = await cancelStagingJob(pool, session, {
        jobId: parsed.data.jobId,
      });
      return stageJson(result);
    }
    const result = await runStagingWorkerTick(pool, {
      tenant: session,
      workerId: `manual-${session.userId}`,
    });
    return stageJson({ tick: result });
  } catch (error) {
    if (error instanceof StagingJobError) {
      return stageJson({ error: error.message, code: error.code }, 422);
    }
    throw error;
  }
}
