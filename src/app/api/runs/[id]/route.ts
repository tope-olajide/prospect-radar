import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { getRun } from "@/jobs/store";
import { getScanSteps } from "@/modules/discovery/scan";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view this run.");
  const { id } = await params;
  const run = getRun(resolved.sqlite, resolved.workspaceId, id);
  if (!run) return apiError(404, "RUN_NOT_FOUND", "That run is not available.");
  return apiJson({
    run,
    steps: getScanSteps(resolved.sqlite, resolved.workspaceId, id),
  });
}
