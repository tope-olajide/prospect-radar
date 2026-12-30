import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { getOpportunity, updateOpportunityStage } from "@/modules/opportunities";
import { getTrack } from "@/modules/tracks";
import { assessCareerOpportunity, persistAssessment } from "@/modules/qualification";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view this opportunity.");
  const { id } = await params;
  const opportunity = getOpportunity(resolved.sqlite, resolved.workspaceId, id);
  if (!opportunity) return apiError(404, "OPPORTUNITY_NOT_FOUND", "That opportunity is not available.");
  return apiJson({ opportunity });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to update this opportunity.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return apiError(422, "INVALID_INPUT", "Check the update and try again.");
  const opportunity = getOpportunity(resolved.sqlite, resolved.workspaceId, id);
  if (!opportunity) return apiError(404, "OPPORTUNITY_NOT_FOUND", "That opportunity is not available.");
  const version = typeof body.version === "number" ? body.version : opportunity.version;
  let stage = opportunity.stage;
  if (body.stage !== undefined) {
    if (body.stage !== "new" && body.stage !== "saved" && body.stage !== "dismissed") {
      return apiError(422, "INVALID_INPUT", "Choose a valid opportunity status.");
    }
    stage = body.stage;
  }
  const corrections =
    body.corrections && typeof body.corrections === "object"
      ? (body.corrections as Record<string, unknown>)
      : undefined;
  const track = getTrack(resolved.sqlite, resolved.workspaceId, "career");
  if (body.stage !== undefined || corrections) {
    if (!track) return apiError(422, "TRACK_REQUIRED", "Activate a Career track to assess this result.");
    if (body.stage !== undefined) {
      const updated = updateOpportunityStage(
        resolved.sqlite,
        resolved.workspaceId,
        id,
        stage as "new" | "saved" | "dismissed",
        version,
      );
      if (!updated.ok) {
        return updated.reason === "conflict"
          ? apiError(409, "VERSION_CONFLICT", "This opportunity changed. Refresh and try again.")
          : apiError(404, "OPPORTUNITY_NOT_FOUND", "That opportunity is not available.");
      }
    }
    if (corrections) {
      const applied: Record<string, number | null> = {};
      for (const [name, value] of Object.entries(corrections)) {
        if (value === null || (typeof value === "number" && Number.isFinite(value))) {
          applied[name] = value as number | null;
        }
      }
      let compensation: unknown = null;
      try {
        compensation = opportunity.compensation ? JSON.parse(JSON.stringify(opportunity.compensation)) : null;
      } catch {
        compensation = null;
      }
      const result = assessCareerOpportunity({
        title: opportunity.title,
        description: opportunity.description ?? "",
        location: opportunity.location,
        workMode: opportunity.workMode,
        availability: opportunity.availability,
        compensation,
        publishedAt: opportunity.publishedAt,
        preferences: track.preferences,
        weights: track.scoringWeights,
        corrections: applied,
      });
      persistAssessment(resolved.sqlite, {
        workspaceId: resolved.workspaceId,
        opportunityId: id,
        trackId: track.id,
        result,
      });
    }
  }
  const updated = getOpportunity(resolved.sqlite, resolved.workspaceId, id);
  return apiJson({ opportunity: updated });
}
