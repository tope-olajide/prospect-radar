import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { getGrowthReport, ReportError } from "@/modules/analytics";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view reports.");
  const url = new URL(request.url);
  try {
    const report = getGrowthReport(resolved.sqlite, resolved.workspaceId, {
      from: url.searchParams.get("from"),
      to: url.searchParams.get("to"),
      track: url.searchParams.get("track"),
    });
    return apiJson({ report });
  } catch (error) {
    if (error instanceof ReportError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
}
