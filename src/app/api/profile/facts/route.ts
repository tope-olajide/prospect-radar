import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { hasValidStageCsrf, stageGuard, stageJson } from "@/lib/stage-http";
import { getStagingSessionFromRequest } from "@/lib/stage-session";
import {
  createStagingManualFact,
  StagingProfileFactConflictError,
} from "@/modules/profile/postgres";

const factSchema = z
  .object({
    type: z.enum([
      "summary",
      "skill",
      "service",
      "goal",
      "experience",
      "education",
      "achievement",
      "certification",
      "rate",
      "availability",
    ]),
    key: z.string().trim().min(1).max(80),
    value: z.union([
      z.string().trim().min(1).max(1000),
      z.array(z.string().trim().min(1).max(200)).min(1).max(30),
    ]),
  })
  .strict();

export async function POST(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);
  if (!hasValidStageCsrf(request)) return stageJson({ error: "Invalid CSRF" }, 403);

  const body = await request.json().catch(() => null);
  const parsed = factSchema.safeParse(body);
  if (!parsed.success) {
    return stageJson({ error: "Add a type, label and value for the fact" }, 422);
  }

  try {
    const fact = await createStagingManualFact(
      getPostgresStagingPool(),
      session,
      parsed.data,
    );
    if (!fact) return stageJson({ error: "Profile not found" }, 404);
    return stageJson({ fact }, 201);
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
