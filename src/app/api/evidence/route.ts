import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { boxFileUrl } from "@/integrations/box";
import {
  decodeEvidenceCursor,
  listEvidenceFiles,
  searchEvidencePage,
} from "@/modules/evidence";
import { listFactEvidence, listReviewFlags } from "@/modules/evidence/lineage";
import { listProfileFacts } from "@/modules/profile";

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view evidence.");
  const { sqlite, workspaceId } = resolved;
  const url = new URL(request.url);
  const query = (url.searchParams.get("q") ?? "").trim();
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
  const files = listEvidenceFiles(sqlite, workspaceId).map((file) => ({
    ...file,
    sourceUrl: boxFileUrl(file.boxFileId),
  }));
  const page =
    query || type
      ? searchEvidencePage(sqlite, workspaceId, query, { type: type || undefined, cursor, limit })
      : { items: [], nextCursor: null };
  const search = page.items.map((item) => ({
    ...item,
    sourceUrl: boxFileUrl(item.file.boxFileId),
  }));
  const proposedFacts = listProfileFacts(sqlite, workspaceId)
    .filter((fact) => fact.sourceType === "box" && fact.status === "proposed")
    .map((fact) => ({
      ...fact,
      evidence: listFactEvidence(sqlite, workspaceId, fact.id),
    }));
  return apiJson({
    files,
    search,
    proposedFacts,
    reviewFlags: listReviewFlags(sqlite, workspaceId),
    query,
    nextCursor: page.nextCursor,
  });
}
