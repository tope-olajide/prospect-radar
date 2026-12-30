import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { decideProfileFact } from "@/modules/profile";
import { flagFactDependents } from "@/modules/evidence/lineage";

const decisionSchema = z
  .object({
    decision: z.enum(["confirm", "edit", "reject"]),
    value: z
      .union([
        z.string().trim().min(1).max(1000),
        z.array(z.string().trim().min(1).max(200)).min(1).max(30),
      ])
      .optional(),
  })
  .strict()
  .refine((value) => value.decision !== "edit" || value.value !== undefined, {
    message: "An edited value is required.",
    path: ["value"],
  });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to review profile facts.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const body = await request.json().catch(() => null);
  const parsed = decisionSchema.safeParse(body);
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Choose confirm, edit or reject.");

  const { id } = await params;
  const fact = decideProfileFact(
    resolved.sqlite,
    resolved.workspaceId,
    id,
    parsed.data.decision,
    parsed.data.value,
  );
  if (!fact) return apiError(404, "FACT_NOT_FOUND", "That profile fact is not available.");
  if (parsed.data.decision !== "confirm") {
    flagFactDependents(
      resolved.sqlite,
      resolved.workspaceId,
      id,
      parsed.data.decision === "edit" ? "cited_fact_changed" : "cited_fact_rejected",
      { decision: parsed.data.decision },
    );
  }
  return apiJson({ fact });
}
