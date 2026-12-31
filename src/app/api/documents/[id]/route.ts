import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { hasValidStageCsrf, stageJson } from "@/lib/stage-http";
import { getStagingSessionFromRequest } from "@/lib/stage-session";
import { approveWorkspaceDocument, saveWorkspaceDocument } from "@/modules/workspace/postgres";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), content: z.string().min(1).max(200000) }).strict(),
  z.object({ action: z.literal("approve"), note: z.string().trim().max(2000).optional() }).strict(),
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
    const result =
      parsed.data.action === "save"
        ? await saveWorkspaceDocument(getPostgresStagingPool(), session, id, parsed.data.content)
        : await approveWorkspaceDocument(
            getPostgresStagingPool(),
            session,
            id,
            parsed.data.note ?? null,
          );
    if (!result) return stageJson({ error: "Document not found" }, 404);
    return stageJson(result);
  } catch (error) {
    if (error instanceof Error && /content cannot be empty|content is too long/.test(error.message)) {
      return stageJson({ error: error.message }, 422);
    }
    throw error;
  }
}
