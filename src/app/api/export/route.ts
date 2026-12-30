import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { buildExport, ExportError } from "@/modules/exports";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to export your history.");
  const url = new URL(request.url);
  try {
    const bundle = buildExport(resolved.sqlite, resolved.workspaceId, {
      from: url.searchParams.get("from"),
      to: url.searchParams.get("to"),
      includePrivateLinks: url.searchParams.get("includePrivateLinks") === "1",
    });
    const share = url.searchParams.get("share") === "1";
    return apiJson(share ? { summary: bundle.shareableSummary } : bundle);
  } catch (error) {
    if (error instanceof ExportError) return apiError(error.status, error.code, error.message);
    throw error;
  }
}
