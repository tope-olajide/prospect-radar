import { getPostgresStagingPool } from "@/db/postgres/pool";
import { isStageOwnerGateFailure, requireStageOwner } from "@/lib/stage-owner";
import { stageJson } from "@/lib/stage-http";
import { geminiStageErrorResponse } from "@/modules/gemini/errors";
import { getGeminiStatus } from "@/modules/gemini/postgres";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const gate = await requireStageOwner(request);
  if (isStageOwnerGateFailure(gate)) return gate.response;
  try {
    const status = await getGeminiStatus(getPostgresStagingPool(), gate.session);
    return stageJson(status);
  } catch (error) {
    return geminiStageErrorResponse(error);
  }
}
