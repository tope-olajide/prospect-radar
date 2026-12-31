import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { boxStageErrorResponse } from "@/lib/box-stage-error";
import { stageJson } from "@/lib/stage-http";
import { isStageOwnerGateFailure, requireStageOwner } from "@/lib/stage-owner";
import {
  getStagingBoxProvider,
  importStagingBoxFiles,
} from "@/modules/box/postgres";

const bodySchema = z
  .object({
    connectionId: z.string().uuid(),
    fileIds: z
      .array(z.string().regex(/^[A-Za-z0-9_-]{1,128}$/))
      .min(1)
      .max(20),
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
    return stageJson({ error: "Choose between one and twenty valid Box files." }, 422);
  }
  try {
    const results = await importStagingBoxFiles(
      getPostgresStagingPool(),
      gate.session,
      provider,
      parsed.data,
    );
    return stageJson({ results }, results.some((item) => item.status === "failed") ? 207 : 200);
  } catch (error) {
    return boxStageErrorResponse(error);
  }
}
