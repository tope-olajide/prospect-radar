import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { hasValidStageCsrf, stageGuard, stageJson } from "@/lib/stage-http";
import { getStagingSessionFromRequest } from "@/lib/stage-session";
import {
  decideStagingProfileFact,
  StagingProfileFactConflictError,
} from "@/modules/profile/postgres";

const decisionSchema = z
  .object({
    decision: z.enum(["confirm", "edit", "reject"]),
    value: z
      .union([
        z.string().trim().min(1).max(1000),
        z.array(z.string().trim().min(1).max(200)).min(1).max(30),
      ])
      .optional(),
  })
  .strict()
  .refine((value) => value.decision !== "edit" || value.value !== undefined, {
    message: "An edited value is required.",
    path: ["value"],
  });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);
  if (!hasValidStageCsrf(request)) return stageJson({ error: "Invalid CSRF" }, 403);

  const body = await request.json().catch(() => null);
  const parsed = decisionSchema.safeParse(body);
  if (!parsed.success) {
    return stageJson({ error: "Choose confirm, edit or reject" }, 422);
  }

  const { id } = await params;
  try {
    const fact = await decideStagingProfileFact(
      getPostgresStagingPool(),
      session,
      id,
      parsed.data.decision,
      parsed.data.value,
    );
    if (!fact) return stageJson({ error: "That profile fact is not available" }, 404);
    return stageJson({ fact });
  } catch (error) {
    if (error instanceof StagingProfileFactConflictError) {
      return stageJson(
        { error: "A confirmed fact with this label already exists." },
        409,
      );
    }
    throw error;
  }
}
