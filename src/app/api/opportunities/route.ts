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
  const type = (url.searchParams.get("type") ?? "").trim();
  if (type && !["career", "client", "project"].includes(type)) {
    return apiError(422, "INVALID_FILTER", "Choose a valid discovery track.");
  }
  const location = (url.searchParams.get("location") ?? "").trim();
  const compensation = (url.searchParams.get("compensation") ?? "").trim();
  if (location.length > 100 || compensation.length > 100) {
    return apiError(422, "INVALID_FILTER", "Location and compensation filters must be 100 characters or fewer.");
  }
  const scoreParam = (name: string): number | undefined | null => {
    const raw = (url.searchParams.get(name) ?? "").trim();
    if (!raw) return undefined;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
  };
  const minScore = scoreParam("minScore");
  const maxScore = scoreParam("maxScore");
  if (minScore === null || maxScore === null || (minScore !== undefined && maxScore !== undefined && minScore > maxScore)) {
    return apiError(422, "INVALID_FILTER", "Scores must be between 0 and 1, with minimum not above maximum.");
  }
  const dateParam = (name: string, endOfDay: boolean): string | undefined | null => {
    const raw = (url.searchParams.get(name) ?? "").trim();
    if (!raw) return undefined;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(`${raw}T00:00:00.000Z`))) return null;
    return endOfDay ? `${raw}T23:59:59.999Z` : `${raw}T00:00:00.000Z`;
  };
  const publishedFrom = dateParam("publishedFrom", false);
  const publishedTo = dateParam("publishedTo", true);
  const deadlineFrom = dateParam("deadlineFrom", false);
  const deadlineTo = dateParam("deadlineTo", true);
  if (publishedFrom === null || publishedTo === null || deadlineFrom === null || deadlineTo === null) {
    return apiError(422, "INVALID_FILTER", "Dates must use YYYY-MM-DD.");
  }
  if (publishedFrom && publishedTo && publishedFrom > publishedTo) {
    return apiError(422, "INVALID_FILTER", "Published dates are out of order.");
  }
  if (deadlineFrom && deadlineTo && deadlineFrom > deadlineTo) {
    return apiError(422, "INVALID_FILTER", "Deadline dates are out of order.");
  }
  const limit = Number(url.searchParams.get("limit") ?? "30");
  const page = listOpportunities(resolved.sqlite, resolved.workspaceId, {
    priority: priority || undefined,
    stage: stage || undefined,
    type: type || undefined,
    provider: (url.searchParams.get("provider") ?? "").trim() || undefined,
    location: location || undefined,
    compensation: compensation || undefined,
    minScore,
    maxScore,
    publishedFrom,
    publishedTo,
    deadlineFrom,
    deadlineTo,
    query: query || undefined,
    cursor: url.searchParams.get("cursor") ?? undefined,
    limit: Number.isFinite(limit) ? limit : 30,
  });
  return apiJson(page);
}
