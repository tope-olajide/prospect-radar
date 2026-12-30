import { stageJson } from "@/lib/stage-http";
import { isStageOwnerGateFailure, requireStageOwner } from "@/lib/stage-owner";
import {
  boxStagingConfigured,
  listStagingBoxConnections,
} from "@/modules/box/postgres";
import { getPostgresStagingPool } from "@/db/postgres/pool";

export async function GET(request: Request) {
  const gate = await requireStageOwner(request);
  if (isStageOwnerGateFailure(gate)) return gate.response;
  const connections = await listStagingBoxConnections(
    getPostgresStagingPool(),
    gate.session,
  );
  return stageJson({
    configured: boxStagingConfigured(),
    connections,
  });
}
