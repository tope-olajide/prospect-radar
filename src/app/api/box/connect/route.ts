import { getPostgresStagingPool } from "@/db/postgres/pool";
import { boxStageErrorResponse } from "@/lib/box-stage-error";
import { stageJson } from "@/lib/stage-http";
import { isStageOwnerGateFailure, requireStageOwner } from "@/lib/stage-owner";
import {
  beginStagingBoxConnect,
  getStagingBoxProvider,
} from "@/modules/box/postgres";

export async function POST(request: Request) {
  const gate = await requireStageOwner(request, { csrf: true });
  if (isStageOwnerGateFailure(gate)) return gate.response;
  const provider = getStagingBoxProvider(gate.session.workspaceId);
  if (!provider) {
    return stageJson(
      {
        error: "Box authorization is not configured for staging.",
        code: "BOX_OAUTH_UNAVAILABLE",
      },
      503,
    );
  }
  try {
    const started = await beginStagingBoxConnect(
      getPostgresStagingPool(),
      gate.session,
      provider,
    );
    return stageJson(started, 201);
  } catch (error) {
    return boxStageErrorResponse(error);
  }
}
