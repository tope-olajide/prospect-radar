import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import {
  getScanSteps,
  lastCareerScan,
  queueCareerScan,
  ScanSetupError,
} from "@/modules/discovery/scan";

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view scans.");
  const summary = lastCareerScan(resolved.sqlite, resolved.workspaceId);
  return apiJson({
    run: summary,
    steps: summary ? getScanSteps(resolved.sqlite, resolved.workspaceId, summary.id) : [],
  });
}

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to start a scan.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const body = (await request.json().catch(() => null)) as { idempotencyKey?: unknown } | null;
  if (body?.idempotencyKey !== undefined && typeof body.idempotencyKey !== "string") {
    return apiError(422, "INVALID_INPUT", "The scan request is invalid.");
  }
  if (typeof body?.idempotencyKey === "string" && body.idempotencyKey.length > 100) {
    return apiError(422, "INVALID_INPUT", "The scan request is too long.");
  }
  try {
    const queued = queueCareerScan(resolved.sqlite, resolved.workspaceId, {
      idempotencyKey: body?.idempotencyKey,
    });
    return apiJson(
      {
        runId: queued.runId,
        jobId: queued.jobId,
        existing: queued.existing,
        run: queued.summary,
      },
      queued.existing ? 200 : 202,
    );
  } catch (error) {
    if (error instanceof ScanSetupError) {
      return apiError(422, "SCAN_SETUP_REQUIRED", error.message);
    }
    console.error("Scan queue failed", error);
    return apiError(500, "SCAN_QUEUE_FAILED", "The scan could not be queued.");
  }
}
