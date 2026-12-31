import { getPostgresStagingPool } from "@/db/postgres/pool";
import { adminGuard, adminJson } from "@/lib/admin-http";
import { getAdminSessionFromRequest } from "@/lib/admin-session";
import { listPlatformAdminAudit } from "@/modules/admin/postgres";

export async function GET(request: Request) {
  const unavailable = adminGuard();
  if (unavailable) return unavailable;
  const session = await getAdminSessionFromRequest(request);
  if (!session) return adminJson({ error: "Unauthorized" }, 401);
  const url = new URL(request.url);
  const rawLimit = Number(url.searchParams.get("limit") ?? "100");
  const limit = Number.isFinite(rawLimit) ? rawLimit : 100;
  const entries = await listPlatformAdminAudit(
    getPostgresStagingPool(),
    session,
    limit,
  );
  return adminJson({ entries });
}
