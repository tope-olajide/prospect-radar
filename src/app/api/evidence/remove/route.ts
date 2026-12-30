import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { removeEvidenceEntry, removeEvidenceFile } from "@/modules/evidence";
import { flagFactDependents } from "@/modules/evidence/lineage";

const schema = z
  .object({
    id: z.string().min(1).max(128).optional(),
    evidenceFileId: z.string().min(1).max(128).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.id || value.evidenceFileId), {
    message: "Choose evidence to remove.",
  });

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to remove evidence.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError(422, "INVALID_INPUT", "Choose evidence to remove.");
  }
  const { sqlite, workspaceId } = resolved;
  if (parsed.data.evidenceFileId) {
    const fileId = parsed.data.evidenceFileId;
    const facts = sqlite
      .prepare(
        "SELECT DISTINCT profile_fact_id FROM fact_evidence WHERE evidence_file_id = ? AND workspace_id = ?",
      )
      .all(fileId, workspaceId) as { profile_fact_id: string }[];
    if (!removeEvidenceFile(sqlite, workspaceId, fileId)) {
      return apiError(404, "EVIDENCE_NOT_FOUND", "That evidence file is not available.");
    }
    for (const fact of facts) {
      flagFactDependents(sqlite, workspaceId, fact.profile_fact_id, "evidence_removed", {
        evidenceFileId: fileId,
      });
    }
    return apiJson({ removed: true });
  }
  const itemId = parsed.data.id;
  if (!itemId) return apiError(422, "INVALID_INPUT", "Choose evidence to remove.");
  const item = sqlite
    .prepare(
      `SELECT ei.id, ei.evidence_file_id FROM evidence_items ei
       JOIN evidence_files ef ON ef.id = ei.evidence_file_id
       WHERE ei.id = ? AND ef.workspace_id = ?`,
    )
    .get(itemId, workspaceId) as { id: string; evidence_file_id: string } | undefined;
  if (!item) return apiError(404, "EVIDENCE_NOT_FOUND", "That evidence item is not available.");
  removeEvidenceEntry(sqlite, itemId, workspaceId);
  const facts = sqlite
    .prepare(
      "SELECT DISTINCT profile_fact_id FROM fact_evidence WHERE evidence_item_id = ? AND workspace_id = ?",
    )
    .all(itemId, workspaceId) as { profile_fact_id: string }[];
  for (const fact of facts) {
    flagFactDependents(sqlite, workspaceId, fact.profile_fact_id, "evidence_removed", {
      evidenceItemId: itemId,
    });
  }
  return apiJson({ removed: true });
}
