import { z } from "zod";
import {
  isPostgresStagingDiscoveryEnabled,
  isPostgresStagingScheduledDiscoveryEnabled,
} from "@/db/postgres/config";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { hasValidStageCsrf, stageGuard, stageJson } from "@/lib/stage-http";
import { getStagingSessionFromRequest } from "@/lib/stage-session";
import {
  getStagingSchedule,
  StagingScheduleError,
  updateStagingSchedule,
} from "@/modules/jobs/postgres-schedules";

export const dynamic = "force-dynamic";

const patchSchema = z
  .object({
    enabled: z.boolean(),
    consent: z.boolean(),
    intervalSeconds: z.number().int().optional(),
  })
  .strict();

export async function GET(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);
  const schedule = await getStagingSchedule(getPostgresStagingPool(), session);
  return stageJson({
    schedule,
    flags: {
      discoveryEnabled: isPostgresStagingDiscoveryEnabled(),
      scheduledDiscoveryEnabled: isPostgresStagingScheduledDiscoveryEnabled(),
    },
  });
}

export async function PATCH(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);
  if (!hasValidStageCsrf(request)) return stageJson({ error: "Invalid CSRF" }, 403);

  const body = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return stageJson({ error: "Check the schedule settings and try again" }, 422);
  }
  try {
    const schedule = await updateStagingSchedule(
      getPostgresStagingPool(),
      session,
      parsed.data,
    );
    return stageJson({ schedule });
  } catch (error) {
    if (error instanceof StagingScheduleError) {
      return stageJson(
        { error: error.message, code: error.code },
        error.code === "OWNER_REQUIRED" ? 403 : 422,
      );
    }
    throw error;
  }
}
