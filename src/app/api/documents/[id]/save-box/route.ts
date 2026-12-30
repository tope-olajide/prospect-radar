import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { saveDocumentToBox } from "@/modules/documents/box";
import { PreparationError } from "@/modules/preparation";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    revision: z.number().int().positive(),
    destinationFolderId: z.string().trim().min(1).max(128),
    reconcile: z.boolean().optional(),
  })
  .strict();

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to save this document to Box.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError(422, "INVALID_INPUT", "Choose the approved revision and Box folder.");
  }
  const { id } = await params;
  try {
    const result = await saveDocumentToBox(resolved.sqlite, {
      workspaceId: resolved.workspaceId,
      documentId: id,
      revision: parsed.data.revision,
      destinationFolderId: parsed.data.destinationFolderId,
      reconcile: parsed.data.reconcile,
    });
    return apiJson(result);
  } catch (error) {
    if (error instanceof PreparationError) {
      return apiError(error.status, error.code, error.message, {
        recoverable: error.code === "BOX_UPLOAD_UNCERTAIN",
      });
    }
    throw error;
  }
}
