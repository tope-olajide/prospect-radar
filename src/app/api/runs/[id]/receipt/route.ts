import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { getRunReceipt } from "@/modules/runs/receipts";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) {
    return apiError(401, "UNAUTHENTICATED", "Sign in to view a run receipt.");
  }
  const { id } = await context.params;
  const receipt = getRunReceipt(resolved.sqlite, resolved.workspaceId, id);
  if (!receipt) {
    return apiError(404, "NOT_FOUND", "Run receipt not found.");
  }
  return apiJson({ receipt });
}
