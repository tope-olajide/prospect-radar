import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { listOpportunities } from "@/modules/opportunities";

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view opportunities.");
  const url = new URL(request.url);
  const priority = (url.searchParams.get("priority") ?? "").trim();
  if (priority && !["High", "Review", "Low", "Disqualified"].includes(priority)) {
    return apiError(422, "INVALID_FILTER", "Choose a valid priority filter.");
  }
  const stage = (url.searchParams.get("stage") ?? "").trim();
  if (stage && !["new", "saved", "dismissed"].includes(stage)) {
    return apiError(422, "INVALID_FILTER", "Choose a valid status filter.");
  }
  const query = (url.searchParams.get("q") ?? "").trim();
  if (query.length > 100) return apiError(422, "INVALID_QUERY", "Search text must be 100 characters or fewer.");
  const limit = Number(url.searchParams.get("limit") ?? "30");
  const page = listOpportunities(resolved.sqlite, resolved.workspaceId, {
    priority: priority || undefined,
    stage: stage || undefined,
    provider: (url.searchParams.get("provider") ?? "").trim() || undefined,
    query: query || undefined,
    cursor: url.searchParams.get("cursor") ?? undefined,
    limit: Number.isFinite(limit) ? limit : 30,
  });
  return apiJson(page);
}
