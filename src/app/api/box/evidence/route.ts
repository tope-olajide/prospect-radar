import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { boxStageErrorResponse } from "@/lib/box-stage-error";
import { stageJson } from "@/lib/stage-http";
import { isStageOwnerGateFailure, requireStageOwner } from "@/lib/stage-owner";
import { listStagingBoxEvidence } from "@/modules/box/postgres";

const querySchema = z.object({ connectionId: z.string().uuid() });

export async function GET(request: Request) {
  const gate = await requireStageOwner(request);
  if (isStageOwnerGateFailure(gate)) return gate.response;
  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    connectionId: url.searchParams.get("connectionId"),
  });
  if (!parsed.success) return stageJson({ error: "That Box connection is not valid." }, 422);
  try {
    const evidence = await listStagingBoxEvidence(
      getPostgresStagingPool(),
      gate.session,
      parsed.data.connectionId,
    );
    return stageJson({ evidence });
  } catch (error) {
    return boxStageErrorResponse(error);
  }
}
