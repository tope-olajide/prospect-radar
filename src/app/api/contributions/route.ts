import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { listContributions } from "@/modules/discovery/contributions";

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view provider contributions.");
  const runId = new URL(request.url).searchParams.get("runId")?.trim() || undefined;
  return apiJson({ items: listContributions(resolved.sqlite, resolved.workspaceId, runId) });
}
