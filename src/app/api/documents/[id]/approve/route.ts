import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { approveDocument } from "@/modules/documents";
import { PreparationError } from "@/modules/preparation";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    expectedRevision: z.number().int().positive(),
    destination: z.string().trim().min(1).max(300),
    action: z.enum(["export", "save_box"]),
  })
  .strict();

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to approve this document.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError(422, "INVALID_INPUT", "Show the exact destination and action before approval.");
  }
  const { id } = await params;
  try {
    const approval = approveDocument(resolved.sqlite, {
      workspaceId: resolved.workspaceId,
      documentId: id,
      expectedRevision: parsed.data.expectedRevision,
      destination: parsed.data.destination,
      action: parsed.data.action,
      approvedBy: resolved.workspaceId,
      source: "preparation_studio",
    });
    return apiJson({ approval }, 201);
  } catch (error) {
    if (error instanceof PreparationError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
}
