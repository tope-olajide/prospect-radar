import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { getProfile } from "@/modules/profile";
import {
  TRACK_TYPES,
  defaultScoringWeights,
  parseTrackPreferences,
  trackWriteSchema,
} from "@/modules/tracks/schema";
import { upsertTrack } from "@/modules/tracks";
import { getTrack } from "@/modules/tracks";
import { recalculateCareerAssessments } from "@/modules/qualification";

function isTrackType(value: string): value is (typeof TRACK_TYPES)[number] {
  return (TRACK_TYPES as readonly string[]).includes(value);
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ type: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to update track preferences.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }

  const { type } = await params;
  if (!isTrackType(type)) return apiError(404, "TRACK_NOT_FOUND", "That track is not available.");

  const body = await request.json().catch(() => null);
  const parsed = trackWriteSchema.safeParse(body);
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Check the track settings and try again.");
  if (parsed.data.active && !parsed.data.activationConfirmed) {
    return apiError(422, "CONFIRMATION_REQUIRED", "Confirm that you want to activate this track.");
  }

  let preferencesResult: Record<string, unknown>;
  try {
    preferencesResult = parseTrackPreferences(type, parsed.data.preferences) as Record<string, unknown>;
  } catch {
    return apiError(422, "INVALID_PREFERENCES", "Check the track preferences and try again.");
  }

  const suppliedWeights = parsed.data.scoringWeights;
  const hasSuppliedWeights = Object.keys(suppliedWeights).length > 0;
  const weightTotal = Object.values(suppliedWeights).reduce((sum, weight) => sum + (weight ?? 0), 0);
  if (hasSuppliedWeights && weightTotal <= 0) {
    return apiError(422, "INVALID_WEIGHTS", "At least one scoring weight must be above zero.");
  }

  const profile = getProfile(resolved.sqlite, resolved.workspaceId);
  if (!profile) return apiError(404, "PROFILE_NOT_FOUND", "No profile exists for this workspace.");

  upsertTrack(resolved.sqlite, {
    profileId: profile.id,
    type,
    active: parsed.data.active,
    preferences: preferencesResult as Record<string, unknown>,
    scoringWeights: hasSuppliedWeights ? suppliedWeights : defaultScoringWeights(),
    activationConfirmed: parsed.data.activationConfirmed,
  });

  const track = getTrack(resolved.sqlite, resolved.workspaceId, type);
  if (track && type === "career") {
    recalculateCareerAssessments(resolved.sqlite, {
      workspaceId: resolved.workspaceId,
      trackId: track.id,
      preferences: track.preferences,
      weights: track.scoringWeights,
    });
  }
  return apiJson({ track });
}
