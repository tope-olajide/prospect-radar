import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { getRuntimeReadiness } from "@/modules/runtime/readiness";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) {
    return apiError(401, "UNAUTHENTICATED", "Sign in to view system readiness.");
  }
  return apiJson(await getRuntimeReadiness(resolved.sqlite, resolved.workspaceId));
}
