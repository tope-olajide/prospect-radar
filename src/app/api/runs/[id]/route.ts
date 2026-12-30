import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { getAgentRun } from "@/agent/runtime";
import { getRun } from "@/jobs/store";
import { getScanSteps } from "@/modules/discovery/scan";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view this run.");
  const { id } = await params;
  const agent = getAgentRun(resolved.sqlite, resolved.workspaceId, id);
  if (agent) return apiJson({ run: agent, agent: true });
  const run = getRun(resolved.sqlite, resolved.workspaceId, id);
  if (!run) return apiError(404, "RUN_NOT_FOUND", "That run is not available.");
  return apiJson({
    run,
    agent: false,
    steps: getScanSteps(resolved.sqlite, resolved.workspaceId, id),
  });
}
