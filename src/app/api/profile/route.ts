import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { getProfile, listProfileFacts, updateProfile } from "@/modules/profile";
import { listTracksForWorkspace } from "@/modules/tracks";

export const dynamic = "force-dynamic";

const patchSchema = z
  .object({
    displayName: z.string().trim().max(120).nullable().optional(),
    headline: z.string().trim().max(160).nullable().optional(),
    location: z.string().trim().max(160).nullable().optional(),
    timezone: z.string().trim().min(1).max(80).optional(),
    summary: z.string().trim().max(4000).nullable().optional(),
    aiProcessingConsent: z.boolean().optional(),
    expectedVersion: z.string().min(1),
  })
  .strict();

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view your profile.");
  const profile = getProfile(resolved.sqlite, resolved.workspaceId);
  if (!profile) return apiError(404, "PROFILE_NOT_FOUND", "No profile exists for this workspace.");
  return apiJson({
    profile,
    facts: listProfileFacts(resolved.sqlite, resolved.workspaceId),
    tracks: listTracksForWorkspace(resolved.sqlite, resolved.workspaceId),
  });
}

export async function PATCH(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to update your profile.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const body = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Check the profile fields and try again.");

  const existing = getProfile(resolved.sqlite, resolved.workspaceId);
  if (!existing) return apiError(404, "PROFILE_NOT_FOUND", "No profile exists for this workspace.");
  if (existing.updatedAt !== parsed.data.expectedVersion) {
    return apiError(409, "STALE_REVISION", "This profile changed. Reload it before saving.");
  }

  const { expectedVersion: _expectedVersion, ...fields } = parsed.data;
  const profile = updateProfile(resolved.sqlite, resolved.workspaceId, fields);
  return apiJson({
    profile,
    facts: listProfileFacts(resolved.sqlite, resolved.workspaceId),
    tracks: listTracksForWorkspace(resolved.sqlite, resolved.workspaceId),
  });
}
