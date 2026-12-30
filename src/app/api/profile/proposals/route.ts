import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { extractProfileFacts, ProfileExtractionError } from "@/integrations/gemini";
import { createProfileFacts } from "@/modules/profile";
import { getOnboardingState, saveOnboardingState } from "@/modules/onboarding";

const proposalSchema = z
  .object({
    description: z.string().trim().min(10).max(8000),
    consent: z.boolean(),
  })
  .strict();

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to propose profile facts.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const body = await request.json().catch(() => null);
  const parsed = proposalSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(422, "INVALID_INPUT", "Describe your work using at least 10 characters.");
  }
  if (!parsed.data.consent) {
    return apiError(
      422,
      "CONSENT_REQUIRED",
      "Allow data processing before sending profile text to the model.",
    );
  }

  const state = getOnboardingState(resolved.sqlite, resolved.workspaceId);
  saveOnboardingState(resolved.sqlite, resolved.workspaceId, {
    draft: {
      ...state.draft,
      description: parsed.data.description,
      descriptionConsent: true,
    },
  });

  try {
    const extracted = await extractProfileFacts({
      description: parsed.data.description,
      consent: true,
    });
    if (extracted.length === 0) {
      return apiJson({ facts: [], message: "No reviewable facts were found. Add facts manually." });
    }
    const facts = createProfileFacts(
      resolved.sqlite,
      resolved.workspaceId,
      extracted.map((fact) => ({
        type: fact.type,
        key: fact.key,
        value: fact.value,
        sourceType: "gemini",
        confidence: fact.confidence,
        status: "proposed" as const,
      })),
    );
    return apiJson({ facts, message: `${facts.length} proposed facts are ready for review.` }, 201);
  } catch (error) {
    if (error instanceof ProfileExtractionError) {
      const status = error.code === "CONSENT_REQUIRED" ? 422 : error.code === "MODEL_UNAVAILABLE" ? 503 : 502;
      return apiError(status, error.code, error.message, { manualEntryAvailable: true });
    }
    return apiError(502, "EXTRACTION_FAILED", "The profile could not be extracted. Add facts manually.");
  }
}
