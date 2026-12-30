import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { boxFileUrl } from "@/integrations/box";
import { decodeEvidenceCursor, searchEvidencePage } from "@/modules/evidence";

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to search evidence.");
  const url = new URL(request.url);
  const query = (url.searchParams.get("q") ?? "").trim();
  if (!query) return apiJson({ results: [], query, nextCursor: null });
  if (query.length > 200) {
    return apiError(422, "INVALID_QUERY", "Search text must be 200 characters or fewer.");
  }
  const type = (url.searchParams.get("type") ?? "").trim();
  if (type && !/^[a-z0-9_.-]{1,64}$/i.test(type)) {
    return apiError(422, "INVALID_TYPE", "Choose a valid evidence type.");
  }
  const rawCursor = url.searchParams.get("cursor");
  const cursor = rawCursor ? decodeEvidenceCursor(rawCursor) : null;
  if (rawCursor && !cursor) {
    return apiError(422, "INVALID_CURSOR", "This evidence page cursor is no longer valid.");
  }
  const parsedLimit = Number(url.searchParams.get("limit") ?? "50");
  const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 50;
  const page = searchEvidencePage(resolved.sqlite, resolved.workspaceId, query, {
    type: type || undefined,
    cursor,
    limit,
  });
  const results = page.items.map((item) => ({
    ...item,
    sourceUrl: boxFileUrl(item.file.boxFileId),
  }));
  return apiJson({ results, query, nextCursor: page.nextCursor });
}
