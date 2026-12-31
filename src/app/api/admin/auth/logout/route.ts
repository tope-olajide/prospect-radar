import { getPostgresStagingPool } from "@/db/postgres/pool";
import { adminGuard, adminJson, adminSecureForRequest, hasValidAdminCsrf } from "@/lib/admin-http";
import { clearAdminSessionCookie } from "@/lib/admin-session";
import { getCookieValue } from "@/lib/request-security";
import {
  ADMIN_SESSION_COOKIE,
  revokePlatformAdminSession,
} from "@/modules/admin/postgres";

export async function POST(request: Request) {
  const unavailable = adminGuard();
  if (unavailable) return unavailable;
  if (!hasValidAdminCsrf(request)) return adminJson({ error: "Invalid CSRF" }, 403);
  const token = getCookieValue(request, ADMIN_SESSION_COOKIE);
  if (token) {
    await revokePlatformAdminSession(getPostgresStagingPool(), token);
  }
  const response = adminJson({ ok: true });
  clearAdminSessionCookie(response, adminSecureForRequest(request));
  return response;
}
