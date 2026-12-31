import { getPostgresStagingPool } from "@/db/postgres/pool";
import { hasValidStageCsrf, stageGuard, stageJson } from "@/lib/stage-http";
import { getStagingSessionFromRequest } from "@/lib/stage-session";
import {
  TRACK_TYPES,
  defaultScoringWeights,
  parseTrackPreferences,
  trackWriteSchema,
} from "@/modules/tracks/schema";
import { upsertStagingTrack, getStagingTrack } from "@/modules/tracks/postgres";
import { completeStagingOnboardingStep } from "@/modules/onboarding/postgres";

function isTrackType(value: string): value is (typeof TRACK_TYPES)[number] {
  return (TRACK_TYPES as readonly string[]).includes(value);
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ type: string }> },
) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);
  if (!hasValidStageCsrf(request)) return stageJson({ error: "Invalid CSRF" }, 403);

  const { type } = await params;
  if (!isTrackType(type)) return stageJson({ error: "That track is not available" }, 404);

  const body = await request.json().catch(() => null);
  const parsed = trackWriteSchema.safeParse(body);
  if (!parsed.success) return stageJson({ error: "Check the track settings and try again" }, 422);
  if (parsed.data.active && !parsed.data.activationConfirmed) {
    return stageJson({ error: "Confirm that you want to activate this track" }, 422);
  }

  let preferences: Record<string, unknown>;
  try {
    preferences = parseTrackPreferences(type, parsed.data.preferences) as Record<
      string,
      unknown
    >;
  } catch {
    return stageJson({ error: "Check the track preferences and try again" }, 422);
  }

  const suppliedWeights = parsed.data.scoringWeights;
  const hasSuppliedWeights = Object.keys(suppliedWeights).length > 0;
  const weightTotal = Object.values(suppliedWeights).reduce(
    (sum, weight) => sum + (weight ?? 0),
    0,
  );
  if (hasSuppliedWeights && weightTotal <= 0) {
    return stageJson({ error: "At least one scoring weight must be above zero" }, 422);
  }

  const pool = getPostgresStagingPool();
  const existing = hasSuppliedWeights
    ? null
    : await getStagingTrack(pool, session, type);
  const track = await upsertStagingTrack(pool, session, {
    type,
    active: parsed.data.active,
    preferences,
    scoringWeights: hasSuppliedWeights
      ? suppliedWeights
      : (existing?.scoringWeights ?? defaultScoringWeights()),
    activationConfirmed: parsed.data.activationConfirmed,
  });
  if (!track) return stageJson({ error: "Profile not found" }, 404);
  await completeStagingOnboardingStep(pool, session, 3);
  return stageJson({ track });
}
