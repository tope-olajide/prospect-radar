import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { removeEvidenceFile } from "@/modules/evidence";
import { flagFactDependents } from "@/modules/evidence/lineage";

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to remove evidence.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const { id } = await params;
  const { sqlite, workspaceId } = resolved;
  const facts = sqlite
    .prepare(
      "SELECT DISTINCT profile_fact_id FROM fact_evidence WHERE evidence_file_id = ? AND workspace_id = ?",
    )
    .all(id, workspaceId) as { profile_fact_id: string }[];
  if (!removeEvidenceFile(sqlite, workspaceId, id)) {
    return apiError(404, "EVIDENCE_NOT_FOUND", "That evidence file is not available.");
  }
  const flagged = facts.reduce(
    (count, fact) =>
      count +
      flagFactDependents(sqlite, workspaceId, fact.profile_fact_id, "evidence_removed", {
        evidenceFileId: id,
      }),
    0,
  );
  return apiJson({ removed: true, flagged });
}
