import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { hasValidStageCsrf, stageGuard, stageJson } from "@/lib/stage-http";
import { getStagingSessionFromRequest } from "@/lib/stage-session";
import {
  finishStagingOnboarding,
  getStagingOnboardingState,
  saveStagingOnboardingState,
} from "@/modules/onboarding/postgres";
import { ONBOARDING_TOTAL_STEPS } from "@/modules/onboarding";

export const dynamic = "force-dynamic";

const stateSchema = z
  .object({
    currentStep: z.number().int().min(1).max(ONBOARDING_TOTAL_STEPS).optional(),
    completedSteps: z
      .array(z.number().int().min(1).max(ONBOARDING_TOTAL_STEPS))
      .max(ONBOARDING_TOTAL_STEPS)
      .optional(),
    draft: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export async function GET(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);

  const state = await getStagingOnboardingState(
    getPostgresStagingPool(),
    session.workspaceId,
  );
  return stageJson({ state });
}

export async function PUT(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);
  if (!hasValidStageCsrf(request)) return stageJson({ error: "Invalid CSRF" }, 403);

  const body = await request.json().catch(() => null);
  const parsed = stateSchema.safeParse(body);
  if (!parsed.success) return stageJson({ error: "Onboarding progress was not valid" }, 422);

  const state = await saveStagingOnboardingState(
    getPostgresStagingPool(),
    session.workspaceId,
    parsed.data,
  );
  return stageJson({ state });
}

export async function POST(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);
  if (!hasValidStageCsrf(request)) return stageJson({ error: "Invalid CSRF" }, 403);

  const result = await finishStagingOnboarding(
    getPostgresStagingPool(),
    session.workspaceId,
  );
  if (result.kind === "profile_missing") {
    return stageJson({ error: "Profile not found" }, 404);
  }
  if (result.kind === "profile_incomplete") {
    return stageJson(
      { error: "Confirm at least one profile fact before finishing" },
      422,
    );
  }
  if (result.kind === "track_incomplete") {
    return stageJson({ error: "Activate at least one track before finishing" }, 422);
  }
  return stageJson({ state: result.state });
}
