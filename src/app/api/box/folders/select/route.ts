import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { boxStageErrorResponse } from "@/lib/box-stage-error";
import { stageJson } from "@/lib/stage-http";
import { isStageOwnerGateFailure, requireStageOwner } from "@/lib/stage-owner";
import {
  getStagingBoxProvider,
  selectStagingBoxFolder,
} from "@/modules/box/postgres";

const bodySchema = z
  .object({
    connectionId: z.string().uuid(),
    folderId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  })
  .strict();

export async function POST(request: Request) {
  const gate = await requireStageOwner(request, { csrf: true });
  if (isStageOwnerGateFailure(gate)) return gate.response;
  const provider = getStagingBoxProvider(gate.session.workspaceId);
  if (!provider) {
    return stageJson(
      { error: "Box authorization is not configured for staging.", code: "BOX_OAUTH_UNAVAILABLE" },
      503,
    );
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return stageJson({ error: "Choose a valid Box folder." }, 422);
  }
  try {
    const connection = await selectStagingBoxFolder(
      getPostgresStagingPool(),
      gate.session,
      provider,
      parsed.data,
    );
    return stageJson({ connection });
  } catch (error) {
    return boxStageErrorResponse(error);
  }
}
