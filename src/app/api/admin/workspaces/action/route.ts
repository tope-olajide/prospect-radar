import { randomUUID } from "node:crypto";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import {
  adminGuard,
  adminJson,
  hasValidAdminCsrf,
} from "@/lib/admin-http";
import { getAdminSessionFromRequest } from "@/lib/admin-session";
import {
  adminWorkspaceActionSchema,
  adjustWorkspaceQuota,
  reactivateWorkspace,
  suspendWorkspace,
} from "@/modules/admin/postgres";

export async function POST(request: Request) {
  const unavailable = adminGuard();
  if (unavailable) return unavailable;
  const session = await getAdminSessionFromRequest(request);
  if (!session) return adminJson({ error: "Unauthorized" }, 401);
  if (!hasValidAdminCsrf(request)) return adminJson({ error: "Invalid CSRF" }, 403);
  const body = await request.json().catch(() => null);
  const parsed = adminWorkspaceActionSchema.safeParse(body);
  if (!parsed.success) {
    return adminJson({ error: "Invalid input", issues: parsed.error.issues.map((i) => i.path.join(".")) }, 422);
  }
  const input = {
    ...parsed.data,
    requestId: request.headers.get("x-request-id") ?? randomUUID(),
  };
  const pool = getPostgresStagingPool();
  const result =
    parsed.data.action === "suspend"
      ? await suspendWorkspace(pool, session, input as Parameters<typeof suspendWorkspace>[2])
      : parsed.data.action === "reactivate"
        ? await reactivateWorkspace(pool, session, input as Parameters<typeof reactivateWorkspace>[2])
        : await adjustWorkspaceQuota(pool, session, input as Parameters<typeof adjustWorkspaceQuota>[2]);
  if (result.kind === "not_found") return adminJson({ error: "Workspace not found" }, 404);
  if (result.kind === "invalid_state") {
    return adminJson({ error: result.message }, 409);
  }
  if (result.kind === "reauth_failed") {
    return adminJson({ error: "Re-authentication failed" }, 403);
  }
  return adminJson({ ok: true, result });
}
