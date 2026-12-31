import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { hasValidStageCsrf, stageJson } from "@/lib/stage-http";
import { getStagingSessionFromRequest } from "@/lib/stage-session";
import { updateWorkspaceOpportunity } from "@/modules/workspace/postgres";

export const dynamic = "force-dynamic";

const bodySchema = z
  .object({
    stage: z.string().trim().min(1).max(40).optional(),
    nextAction: z.string().trim().max(2000).nullable().optional(),
  })
  .refine((value) => value.stage !== undefined || value.nextAction !== undefined, {
    message: "No change was supplied",
  });

export async function PATCH(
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
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return stageJson({ error: "Check the stage or next step and try again" }, 422);
  }
  try {
    const updated = await updateWorkspaceOpportunity(
      getPostgresStagingPool(),
      session,
      id,
      parsed.data,
    );
    if (!updated) return stageJson({ error: "Opportunity not found" }, 404);
    return stageJson({ updated: true });
  } catch (error) {
    if (error instanceof Error && error.message === "Unsupported opportunity stage") {
      return stageJson({ error: error.message }, 422);
    }
    throw error;
  }
}
