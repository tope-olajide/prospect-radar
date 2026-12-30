import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { markDocumentReviewed } from "@/modules/documents";
import { PreparationError } from "@/modules/preparation";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    expectedRevision: z.number().int().positive(),
    note: z.string().trim().max(2000).optional(),
  })
  .strict();

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to review this document.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Check the review request.");
  const { id } = await params;
  try {
    const document = markDocumentReviewed(resolved.sqlite, {
      workspaceId: resolved.workspaceId,
      documentId: id,
      expectedRevision: parsed.data.expectedRevision,
      note: parsed.data.note,
    });
    return apiJson({ document });
  } catch (error) {
    if (error instanceof PreparationError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
}
