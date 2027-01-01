import { getPostgresStagingPool } from "@/db/postgres/pool";
import { stageJson } from "@/lib/stage-http";
import { getStagingSessionFromRequest } from "@/lib/stage-session";
import {
  isPipelineTrackType,
  listPipelineRecords,
} from "@/modules/pipeline/postgres";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);
  const requested = new URL(request.url).searchParams.get("track");
  if (requested && !isPipelineTrackType(requested)) {
    return stageJson({ error: "Choose Career, Client or Project." }, 422);
  }
  const trackType = requested && isPipelineTrackType(requested) ? requested : undefined;
  const records = await listPipelineRecords(
    getPostgresStagingPool(),
    session,
    trackType,
  );
  return stageJson({ records });
}
