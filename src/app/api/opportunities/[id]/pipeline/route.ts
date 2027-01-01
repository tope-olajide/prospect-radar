import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { hasValidStageCsrf, stageJson } from "@/lib/stage-http";
import { getStagingSessionFromRequest } from "@/lib/stage-session";
import {
  getPipelineRecordDetail,
  saveOpportunityToPipeline,
  updatePipelineRecord,
} from "@/modules/pipeline/postgres";

export const dynamic = "force-dynamic";

const dueDate = z
  .string()
  .trim()
  .max(40)
  .nullable()
  .refine(
    (value) => value === null || !Number.isNaN(new Date(value).getTime()),
    "Enter a valid date for the next action.",
  );

const updateSchema = z
  .object({
    stage: z.string().trim().min(1).max(40).optional(),
    notes: z.string().max(10_000).optional(),
    nextAction: z.string().trim().max(2000).nullable().optional(),
    nextActionDueAt: dueDate.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.stage !== undefined ||
      value.notes !== undefined ||
      value.nextAction !== undefined ||
      value.nextActionDueAt !== undefined,
    { message: "Supply a stage, note, or next action to save." },
  );

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return stageJson({ error: "Opportunity not found" }, 404);
  }
  const detail = await getPipelineRecordDetail(
    getPostgresStagingPool(),
    session,
    id,
  );
  if (!detail) return stageJson({ error: "This opportunity is not in your pipeline." }, 404);
  return stageJson(detail);
}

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
  try {
    const result = await saveOpportunityToPipeline(
      getPostgresStagingPool(),
      session,
      id,
    );
    if (!result) return stageJson({ error: "Opportunity not found" }, 404);
    return stageJson(result, result.created ? 201 : 200);
  } catch (error) {
    if (
      error instanceof Error &&
      /does not belong to a Career, Client or Project track/.test(error.message)
    ) {
      return stageJson({ error: error.message }, 422);
    }
    throw error;
  }
}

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
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return stageJson({ error: "Check the stage, note, or next action and try again." }, 422);
  }
  try {
    const record = await updatePipelineRecord(
      getPostgresStagingPool(),
      session,
      id,
      parsed.data,
    );
    if (!record) return stageJson({ error: "This opportunity is not in your pipeline." }, 404);
    return stageJson({ record });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "That stage is not part of this opportunity's workflow."
    ) {
      return stageJson({ error: error.message }, 422);
    }
    throw error;
  }
}
