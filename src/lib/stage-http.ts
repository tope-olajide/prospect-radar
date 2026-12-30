import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import {
  isPostgresStagingEnabled,
  isPostgresStagingSignupEnabled,
} from "@/db/postgres/config";
import {
  STAGE_CSRF_COOKIE,
  STAGE_SESSION_COOKIE,
  STAGE_SESSION_TTL_SECONDS,
} from "@/modules/auth/postgres";
import {
  getCookieValue,
  sessionCookieOptions,
  validateSameOrigin,
} from "@/lib/session";

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

export function stageUnavailable(): NextResponse {
  return new NextResponse("Not found", { status: 404, headers: NO_STORE });
}

export function stageJson(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { ...NO_STORE, ...extraHeaders },
  });
}

export function stageGuard(): NextResponse | null {
  return isPostgresStagingEnabled() ? null : stageUnavailable();
}

/** Registration stays disabled unless the separate staging switch is on. */
export function stageSignupGuard(): NextResponse | null {
  return isPostgresStagingSignupEnabled() ? null : stageUnavailable();
}

export function supportsStagingBrowserSession(request: Request): boolean {
  return validateSameOrigin(request);
}

export function hasValidStageCsrf(request: Request): boolean {
  if (!supportsStagingBrowserSession(request)) return false;
  const expected = getCookieValue(request, STAGE_CSRF_COOKIE);
  const provided = request.headers.get("x-csrf-token");
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function setStageSessionCookie(
  response: NextResponse,
  token: string,
  request: Request,
): void {
  response.cookies.set(STAGE_SESSION_COOKIE, token, {
    ...sessionCookieOptions(request),
    maxAge: STAGE_SESSION_TTL_SECONDS,
  });
}

export function secureForRequest(request: Request): boolean {
  return sessionCookieOptions(request).secure;
}
