import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { isPostgresStagingAdminEnabled } from "@/db/postgres/config";
import {
  ADMIN_CSRF_COOKIE,
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_TTL_SECONDS,
  resolvePlatformAdminSession,
  type PlatformAdminSession,
} from "@/modules/admin/postgres";
import { getCookieValue, sessionCookieOptions } from "@/lib/request-security";
import type { NextResponse } from "next/server";

export { ADMIN_CSRF_COOKIE, ADMIN_SESSION_COOKIE };

export async function getAdminSessionFromRequest(
  request: Request,
): Promise<PlatformAdminSession | null> {
  if (!isPostgresStagingAdminEnabled()) return null;
  const token = getCookieValue(request, ADMIN_SESSION_COOKIE);
  if (!token) return null;
  return resolvePlatformAdminSession(getPostgresStagingPool(), token);
}

export async function requireAdminPageSession(): Promise<PlatformAdminSession> {
  if (!isPostgresStagingAdminEnabled()) notFound();
  const token = (await cookies()).get(ADMIN_SESSION_COOKIE)?.value;
  const session = token
    ? await resolvePlatformAdminSession(getPostgresStagingPool(), token)
    : null;
  if (!session) redirect("/admin/login");
  return session;
}

export function setAdminCsrfCookie(
  response: NextResponse,
  token: string,
  secure: boolean,
): void {
  response.cookies.set(ADMIN_CSRF_COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    secure,
  });
}

export function setAdminSessionCookie(
  response: NextResponse,
  token: string,
  request: Request,
): void {
  response.cookies.set(ADMIN_SESSION_COOKIE, token, {
    ...sessionCookieOptions(request),
    sameSite: "strict",
    maxAge: ADMIN_SESSION_TTL_SECONDS,
  });
}

export function clearAdminSessionCookie(
  response: NextResponse,
  secure: boolean,
): void {
  response.cookies.set(ADMIN_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    secure,
    maxAge: 0,
  });
}
