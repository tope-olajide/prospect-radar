import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import {
  ONBOARDING_TOTAL_STEPS,
  completeOnboardingStep,
  getOnboardingState,
  saveOnboardingState,
} from "@/modules/onboarding";
import { listConfirmedFacts, getProfile } from "@/modules/profile";
import { listActiveTracks } from "@/modules/tracks";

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
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view onboarding progress.");
  return apiJson({ state: getOnboardingState(resolved.sqlite, resolved.workspaceId) });
}

export async function PUT(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to save onboarding progress.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const body = await request.json().catch(() => null);
  const parsed = stateSchema.safeParse(body);
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Onboarding progress was not valid.");

  const state = saveOnboardingState(resolved.sqlite, resolved.workspaceId, parsed.data);
  return apiJson({ state });
}

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to finish onboarding.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }

  const profile = getProfile(resolved.sqlite, resolved.workspaceId);
  if (!profile) return apiError(404, "PROFILE_NOT_FOUND", "No profile exists for this workspace.");
  const facts = listConfirmedFacts(resolved.sqlite, profile.id);
  const tracks = listActiveTracks(resolved.sqlite, profile.id);
  if (facts.length === 0) {
    return apiError(422, "PROFILE_INCOMPLETE", "Confirm at least one profile fact before finishing.");
  }
  if (tracks.length === 0) {
    return apiError(422, "TRACK_INCOMPLETE", "Activate at least one track before finishing.");
  }

  const state = completeOnboardingStep(resolved.sqlite, resolved.workspaceId, ONBOARDING_TOTAL_STEPS);
  if (state.currentStep !== ONBOARDING_TOTAL_STEPS) {
    saveOnboardingState(resolved.sqlite, resolved.workspaceId, { currentStep: ONBOARDING_TOTAL_STEPS });
  }
  return apiJson({ state: { ...state, currentStep: ONBOARDING_TOTAL_STEPS } });
}
