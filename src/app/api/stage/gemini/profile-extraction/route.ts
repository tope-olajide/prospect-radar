import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { isStageOwnerGateFailure, requireStageOwner } from "@/lib/stage-owner";
import { stageJson } from "@/lib/stage-http";
import { geminiStageErrorResponse } from "@/modules/gemini/errors";
import { extractStagingProfileWithGemini } from "@/modules/gemini/postgres";
import { getStagingGeminiRuntime } from "@/modules/gemini/runtime";

const extractionSchema = z
  .object({
    description: z.string().trim().min(10).max(8000),
    requestId: z
      .string()
      .trim()
      .min(8)
      .max(128)
      .regex(/^[A-Za-z0-9_-]+$/, "Invalid request id"),
  })
  .strict();

export async function POST(request: Request) {
  const gate = await requireStageOwner(request, { csrf: true });
  if (isStageOwnerGateFailure(gate)) return gate.response;
  const body = await request.json().catch(() => null);
  const parsed = extractionSchema.safeParse(body);
  if (!parsed.success) {
    return stageJson(
      {
        error: "Describe your work using at least 10 characters and use a valid request id.",
        code: "INVALID_INPUT",
        manualEntryAvailable: true,
      },
      422,
    );
  }

  try {
    const runtime = await getStagingGeminiRuntime();
    const result = await extractStagingProfileWithGemini(
      getPostgresStagingPool(),
      gate.session,
      runtime,
      {
        description: parsed.data.description,
        requestId: parsed.data.requestId,
        signal: request.signal,
      },
    );
    return stageJson(result, result.replayed ? 200 : 201);
  } catch (error) {
    return geminiStageErrorResponse(error);
  }
}
