import { getPostgresStagingPool } from "@/db/postgres/pool";
import { adminGuard, adminJson } from "@/lib/admin-http";
import { getAdminSessionFromRequest } from "@/lib/admin-session";
import { getPlatformAdminOverview } from "@/modules/admin/postgres";

export async function GET(request: Request) {
  const unavailable = adminGuard();
  if (unavailable) return unavailable;
  const session = await getAdminSessionFromRequest(request);
  if (!session) return adminJson({ error: "Unauthorized" }, 401);
  const overview = await getPlatformAdminOverview(getPostgresStagingPool(), session);
  return adminJson(overview);
}
