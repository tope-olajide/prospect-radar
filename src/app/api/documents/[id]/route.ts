import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import {
  DocumentError,
  getDocument,
  listRevisions,
  saveDocumentRevision,
} from "@/modules/documents";
import { PreparationError } from "@/modules/preparation";

export const dynamic = "force-dynamic";

const patchSchema = z
  .object({
    content: z.string().trim().min(1).max(100_000),
    expectedRevision: z.number().int().positive(),
  })
  .strict();

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view this document.");
  const { id } = await params;
  const document = getDocument(resolved.sqlite, resolved.workspaceId, id);
  if (!document) return apiError(404, "DOCUMENT_NOT_FOUND", "That document is not available.");
  return apiJson({
    document,
    revisions: listRevisions(resolved.sqlite, resolved.workspaceId, id),
  });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to edit this document.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const { id } = await params;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError(422, "INVALID_INPUT", "Check the document content and revision.");
  }
  try {
    const document = saveDocumentRevision(resolved.sqlite, {
      workspaceId: resolved.workspaceId,
      documentId: id,
      content: parsed.data.content,
      expectedRevision: parsed.data.expectedRevision,
    });
    return apiJson({ document, revisions: listRevisions(resolved.sqlite, resolved.workspaceId, id) });
  } catch (error) {
    if (error instanceof PreparationError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
}
