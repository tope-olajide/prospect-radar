import { stageJson } from "@/lib/stage-http";
import { isStageOwnerGateFailure, requireStageOwner } from "@/lib/stage-owner";
import {
  boxStagingConfigured,
  boxStagingRestrictedForWorkspace,
  listStagingBoxConnections,
} from "@/modules/box/postgres";
import { getPostgresStagingPool } from "@/db/postgres/pool";

export async function GET(request: Request) {
  const gate = await requireStageOwner(request);
  if (isStageOwnerGateFailure(gate)) return gate.response;
  const restricted = boxStagingRestrictedForWorkspace(gate.session.workspaceId);
  const connections = restricted
    ? []
    : await listStagingBoxConnections(getPostgresStagingPool(), gate.session);
  return stageJson({
    configured: restricted ? false : boxStagingConfigured(gate.session.workspaceId),
    restricted,
    connections,
  });
}
