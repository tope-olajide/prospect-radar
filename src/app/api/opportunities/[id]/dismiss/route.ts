import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { hasValidStageCsrf, stageJson } from "@/lib/stage-http";
import { getStagingSessionFromRequest } from "@/lib/stage-session";
import { dismissOpportunity } from "@/modules/pipeline/postgres";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);
  if (!hasValidStageCsrf(request)) return stageJson({ error: "Invalid CSRF" }, 403);
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return stageJson({ error: "Opportunity not found" }, 404);
  }
  const dismissed = await dismissOpportunity(getPostgresStagingPool(), session, id);
  if (!dismissed) return stageJson({ error: "Opportunity not found" }, 404);
  return stageJson({ dismissed: true });
}
