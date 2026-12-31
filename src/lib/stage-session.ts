import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import {
  STAGE_CSRF_COOKIE,
  STAGE_SESSION_COOKIE,
  resolveStagingSession,
  type StagingSession,
} from "@/modules/auth/postgres";
import { getCookieValue } from "@/lib/request-security";
import type { NextResponse } from "next/server";

export { STAGE_CSRF_COOKIE, STAGE_SESSION_COOKIE };

export async function getStagingSessionFromRequest(
  request: Request,
): Promise<StagingSession | null> {
  const token = getCookieValue(request, STAGE_SESSION_COOKIE);
  if (!token) return null;
  return resolveStagingSession(getPostgresStagingPool(), token);
}

export async function requireStagingPageSession(): Promise<StagingSession> {
  const token = (await cookies()).get(STAGE_SESSION_COOKIE)?.value;
  const session = token
    ? await resolveStagingSession(getPostgresStagingPool(), token)
    : null;
  if (!session) redirect("/login");
  return session;
}

/** Shared, short-lived browser bind for staging state-changing requests. */
export function setStageCsrfCookie(response: NextResponse, token: string, secure: boolean): void {
  response.cookies.set(STAGE_CSRF_COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    secure,
  });
}

export function clearStageSessionCookie(response: NextResponse, secure: boolean): void {
  response.cookies.set(STAGE_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure,
    maxAge: 0,
  });
}
