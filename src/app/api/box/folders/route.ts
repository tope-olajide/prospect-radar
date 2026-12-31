import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { boxStageErrorResponse } from "@/lib/box-stage-error";
import { stageJson } from "@/lib/stage-http";
import { isStageOwnerGateFailure, requireStageOwner } from "@/lib/stage-owner";
import {
  getStagingBoxProvider,
  listStagingBoxFolder,
} from "@/modules/box/postgres";

const querySchema = z.object({
  connectionId: z.string().uuid(),
  folderId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
});

export async function GET(request: Request) {
  const gate = await requireStageOwner(request);
  if (isStageOwnerGateFailure(gate)) return gate.response;
  const provider = getStagingBoxProvider(gate.session.workspaceId);
  if (!provider) {
    return stageJson(
      { error: "Box authorization is not configured for staging.", code: "BOX_OAUTH_UNAVAILABLE" },
      503,
    );
  }
  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    connectionId: url.searchParams.get("connectionId"),
    folderId: url.searchParams.get("folderId"),
  });
  if (!parsed.success) {
    return stageJson({ error: "Choose a valid Box connection and folder." }, 422);
  }
  try {
    const entries = await listStagingBoxFolder(
      getPostgresStagingPool(),
      gate.session,
      provider,
      parsed.data,
    );
    return stageJson({ entries });
  } catch (error) {
    return boxStageErrorResponse(error);
  }
}
