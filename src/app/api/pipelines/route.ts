import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { getPipelineBoard, TRACK_STAGES } from "@/modules/pipelines";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view the pipeline.");
  const track = new URL(request.url).searchParams.get("track") ?? "career";
  if (!(track in TRACK_STAGES)) {
    return apiError(422, "INVALID_TRACK", "Choose the Career, Client, or Project pipeline.");
  }
  const columns = getPipelineBoard(resolved.sqlite, resolved.workspaceId, track);
  return apiJson({
    track,
    columns,
    stages: TRACK_STAGES[track as keyof typeof TRACK_STAGES],
  });
}
