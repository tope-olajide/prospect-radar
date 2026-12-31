import { randomUUID } from "node:crypto";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import {
  adminGuard,
  adminJson,
  adminSecureForRequest,
  hasValidAdminCsrf,
} from "@/lib/admin-http";
import {
  ADMIN_CSRF_COOKIE,
  setAdminSessionCookie,
} from "@/lib/admin-session";
import { getClientIp } from "@/lib/request-security";
import {
  adminLoginSchema,
  loginPlatformAdmin,
} from "@/modules/admin/postgres";

export async function POST(request: Request) {
  const unavailable = adminGuard();
  if (unavailable) return unavailable;
  const body = await request.json().catch(() => null);
  const parsed = adminLoginSchema.safeParse(body);
  if (!parsed.success) return adminJson({ error: "Invalid input" }, 422);
  if (!hasValidAdminCsrf(request)) {
    return adminJson({ error: "Invalid CSRF" }, 403);
  }
  const result = await loginPlatformAdmin(getPostgresStagingPool(), {
    email: parsed.data.email,
    password: parsed.data.password,
    mfaCode: parsed.data.mfaCode,
    clientIp: getClientIp(request),
    requestId: request.headers.get("x-request-id") ?? randomUUID(),
  });
  if (result.kind === "throttled") {
    return adminJson(
      { error: "Too many attempts" },
      429,
      { "Retry-After": String(result.retryAfterSeconds) },
    );
  }
  if (result.kind === "invalid") {
    return adminJson({ error: "Invalid credentials" }, 401);
  }
  const response = adminJson({ ok: true, role: result.role });
  const secure = adminSecureForRequest(request);
  setAdminSessionCookie(response, result.token, request);
  response.cookies.set(ADMIN_CSRF_COOKIE, "", {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    secure,
    maxAge: 0,
  });
  return response;
}
