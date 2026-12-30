import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { createManualProfileFact } from "@/modules/profile";

const factSchema = z
  .object({
    type: z.enum(["summary", "skill", "service", "goal", "experience", "education", "rate", "availability"]),
    key: z.string().trim().min(1).max(80),
    value: z.union([
      z.string().trim().min(1).max(1000),
      z.array(z.string().trim().min(1).max(200)).min(1).max(30),
    ]),
  })
  .strict();

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to add a profile fact.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const body = await request.json().catch(() => null);
  const parsed = factSchema.safeParse(body);
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Add a type, label and value for the fact.");

  const fact = createManualProfileFact(resolved.sqlite, resolved.workspaceId, parsed.data);
  if (!fact) return apiError(404, "PROFILE_NOT_FOUND", "No profile exists for this workspace.");
  return apiJson({ fact }, 201);
}
