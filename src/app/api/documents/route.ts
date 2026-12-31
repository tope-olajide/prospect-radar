import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { hasValidStageCsrf, stageJson } from "@/lib/stage-http";
import { getStagingSessionFromRequest } from "@/lib/stage-session";
import { createWorkspaceManualDocument } from "@/modules/workspace/postgres";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  documentType: z.string().trim().min(2).max(40),
  opportunityId: z.string().uuid(),
});

export async function POST(request: Request) {
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);
  if (!hasValidStageCsrf(request)) return stageJson({ error: "Invalid CSRF" }, 403);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return stageJson({ error: "Choose an opportunity and document type" }, 422);
  try {
    const document = await createWorkspaceManualDocument(
      getPostgresStagingPool(),
      session,
      parsed.data,
    );
    if (!document) return stageJson({ error: "Opportunity not found" }, 404);
    return stageJson({ document }, 201);
  } catch (error) {
    if (error instanceof Error && /confirmed profile fact|Unsupported document type/.test(error.message)) {
      return stageJson({ error: error.message }, 422);
    }
    throw error;
  }
}
