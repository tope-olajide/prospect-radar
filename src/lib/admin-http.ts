import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { isPostgresStagingAdminEnabled } from "@/db/postgres/config";
import { ADMIN_CSRF_COOKIE } from "@/modules/admin/postgres";
import { getCookieValue, sessionCookieOptions, validateSameOrigin } from "@/lib/request-security";

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

export function adminUnavailable(): NextResponse {
  return new NextResponse("Not found", { status: 404, headers: NO_STORE });
}

/** Admin capability is default-off and returns a neutral 404 when disabled. */
export function adminGuard(): NextResponse | null {
  return isPostgresStagingAdminEnabled() ? null : adminUnavailable();
}

export function adminJson(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): NextResponse {
  return NextResponse.json(body, { status, headers: { ...NO_STORE, ...extraHeaders } });
}

export function hasValidAdminCsrf(request: Request): boolean {
  if (!validateSameOrigin(request)) return false;
  const expected = getCookieValue(request, ADMIN_CSRF_COOKIE);
  const provided = request.headers.get("x-csrf-token");
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function adminSecureForRequest(request: Request): boolean {
  return sessionCookieOptions(request).secure;
}
