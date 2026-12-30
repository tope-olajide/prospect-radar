import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { OutcomeError, listOutcomes, recordOutcome } from "@/modules/outcomes";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    opportunityId: z.string().min(1).max(120),
    outcomeType: z.enum(["confirmed", "qualified", "won"]),
    details: z.string().trim().max(1000).optional(),
    amountCents: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
    currency: z.string().trim().length(3).transform((value) => value.toUpperCase()).nullable().optional(),
  })
  .strict();

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view confirmed outcomes.");
  return apiJson({ outcomes: listOutcomes(resolved.sqlite, resolved.workspaceId) });
}

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to record an outcome.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError(422, "INVALID_INPUT", "Record only confirmed actions and a valid amount.");
  }
  try {
    return apiJson(
      { outcome: recordOutcome(resolved.sqlite, { ...parsed.data, workspaceId: resolved.workspaceId }) },
      201,
    );
  } catch (error) {
    if (error instanceof OutcomeError) return apiError(error.status, error.code, error.message);
    throw error;
  }
}
