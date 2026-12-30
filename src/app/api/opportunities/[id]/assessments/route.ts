import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { getOpportunity } from "@/modules/opportunities";
import { getTrack } from "@/modules/tracks";
import {
  assessCareerOpportunity,
  assessClientOpportunity,
  assessProjectOpportunity,
  persistAssessment,
  validateWeights,
} from "@/modules/qualification";
import { listSignals } from "@/modules/signals";

const TRACK_DIMENSIONS: Record<"career" | "client" | "project", string[]> = {
  career: ["skills", "role", "location", "workMode", "seniority", "compensation", "freshness"],
  client: [
    "idealCustomerFit",
    "signalStrength",
    "serviceRelevance",
    "portfolioRelevance",
    "contactRoute",
    "timing",
    "geography",
    "capacity",
    "freshness",
  ],
  project: [
    "skillFit",
    "deliverables",
    "commercialFit",
    "deadlineAndCapacity",
    "eligibility",
    "evidenceStrength",
    "freshness",
  ],
};

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to assess this opportunity.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const { id } = await params;
  const opportunity = getOpportunity(resolved.sqlite, resolved.workspaceId, id);
  if (!opportunity) return apiError(404, "OPPORTUNITY_NOT_FOUND", "That opportunity is not available.");
  const body = (await request.json().catch(() => null)) as {
    expectedVersion?: unknown;
    corrections?: unknown;
    weights?: unknown;
  } | null;
  if (!body) return apiError(422, "INVALID_INPUT", "Check the assessment request and try again.");
  if (
    typeof body.expectedVersion !== "number" ||
    !Number.isInteger(body.expectedVersion) ||
    body.expectedVersion < 0
  ) {
    return apiError(422, "INVALID_INPUT", "The opportunity version is required.");
  }
  if (body.expectedVersion !== opportunity.version) {
    return apiError(409, "VERSION_CONFLICT", "This opportunity changed. Refresh and try again.");
  }
  const trackType =
    opportunity.type === "client" || opportunity.type === "project" ? opportunity.type : "career";
  const track = getTrack(resolved.sqlite, resolved.workspaceId, trackType);
  if (!track) return apiError(422, "TRACK_REQUIRED", "Activate this track to assess the result.");
  const allowedDimensions = new Set(TRACK_DIMENSIONS[trackType]);
  const corrections: Record<string, number | null> = {};
  if (body.corrections && typeof body.corrections === "object") {
    for (const [name, value] of Object.entries(body.corrections as Record<string, unknown>)) {
      if (!allowedDimensions.has(name)) {
        return apiError(422, "INVALID_DIMENSION", "That scoring dimension is not available for this track.");
      }
      if (value === null || (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1)) {
        corrections[name] = value as number | null;
      } else {
        return apiError(422, "INVALID_INPUT", "Corrections must be values from 0 to 1, or unknown.");
      }
    }
  }
  const weights: Record<string, number> = { ...track.scoringWeights };
  if (body.weights && typeof body.weights === "object") {
    for (const [name, value] of Object.entries(body.weights as Record<string, unknown>)) {
      if (!allowedDimensions.has(name)) {
        return apiError(422, "INVALID_DIMENSION", "That scoring dimension is not available for this track.");
      }
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        return apiError(422, "INVALID_WEIGHTS", "Weights must be non-negative numbers.");
      }
      weights[name] = value;
    }
    const weightErrors = validateWeights(weights);
    if (weightErrors.length > 0) {
      return apiError(422, "INVALID_WEIGHTS", weightErrors[0]);
    }
  }
  let result;
  if (trackType === "client") {
    const signal = listSignals(resolved.sqlite, resolved.workspaceId, opportunity.id)[0];
    result = assessClientOpportunity({
      title: opportunity.title,
      description: opportunity.description ?? "",
      excerpt: signal?.excerpt,
      organization: opportunity.organization,
      location: opportunity.location,
      availability: opportunity.availability,
      signalKind: (opportunity.signalKind as "direct_request" | "inferred_need" | null) ?? signal?.kind,
      contact: signal?.contact ?? opportunity.contact,
      publishedAt: opportunity.publishedAt,
      preferences: track.preferences,
      weights,
      corrections,
    });
  } else if (trackType === "project") {
    result = assessProjectOpportunity({
      title: opportunity.title,
      description: opportunity.description ?? "",
      location: opportunity.location,
      availability: opportunity.availability,
      compensation: opportunity.compensation,
      publishedAt: opportunity.publishedAt,
      deadlineAt: opportunity.deadlineAt,
      eligibility: opportunity.eligibility,
      deliverables: opportunity.deliverables,
      preferences: track.preferences,
      weights,
      corrections,
    });
  } else {
    result = assessCareerOpportunity({
      title: opportunity.title,
      description: opportunity.description ?? "",
      location: opportunity.location,
      workMode: opportunity.workMode,
      availability: opportunity.availability,
      compensation: opportunity.compensation,
      publishedAt: opportunity.publishedAt,
      preferences: track.preferences,
      weights,
      corrections,
    });
  }
  persistAssessment(resolved.sqlite, {
    workspaceId: resolved.workspaceId,
    opportunityId: opportunity.id,
    trackId: track.id,
    result,
  });
  return apiJson({ assessment: result });
}
