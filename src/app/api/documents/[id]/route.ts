import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { hasValidStageCsrf, stageJson } from "@/lib/stage-http";
import { getStagingSessionFromRequest } from "@/lib/stage-session";
import {
  reviewWorkspaceDocument,
  saveWorkspaceDocument,
  WorkspaceDocumentRevisionConflictError,
  type WorkspaceDocumentReviewDecision,
} from "@/modules/workspace/postgres";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), content: z.string().min(1).max(200000) }).strict(),
  z.object({
    action: z.literal("approve"),
    revision: z.number().int().positive(),
    note: z.string().trim().max(2000).optional(),
  }).strict(),
  z.object({
    action: z.literal("reject"),
    revision: z.number().int().positive(),
    note: z.string().trim().min(1).max(2000),
  }).strict(),
  z.object({
    action: z.literal("request_changes"),
    revision: z.number().int().positive(),
    note: z.string().trim().min(1).max(2000),
  }).strict(),
]);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);
  if (!hasValidStageCsrf(request)) return stageJson({ error: "Invalid CSRF" }, 403);
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return stageJson({ error: "Document not found" }, 404);
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return stageJson({ error: "Check the document action and try again" }, 422);
  try {
    let result: { revision: number; status: string; revisionId?: string } | null;
    if (parsed.data.action === "save") {
      result = await saveWorkspaceDocument(
        getPostgresStagingPool(),
        session,
        id,
        parsed.data.content,
      );
    } else {
      const decision: WorkspaceDocumentReviewDecision =
        parsed.data.action === "approve"
          ? "approve"
          : parsed.data.action === "reject"
            ? "reject"
            : "request_changes";
      result = await reviewWorkspaceDocument(
        getPostgresStagingPool(),
        session,
        id,
        parsed.data.revision,
        decision,
        parsed.data.note ?? null,
      );
    }
    if (!result) return stageJson({ error: "Document not found" }, 404);
    return stageJson(result);
  } catch (error) {
    if (error instanceof WorkspaceDocumentRevisionConflictError) {
      return stageJson({ error: error.message, code: "REVISION_CONFLICT" }, 409);
    }
    if (error instanceof Error && /content cannot be empty|content is too long/.test(error.message)) {
      return stageJson({ error: error.message }, 422);
    }
    throw error;
  }
}
