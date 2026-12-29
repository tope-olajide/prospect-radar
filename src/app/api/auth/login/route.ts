import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db";
import { authenticateOwner } from "@/modules/auth";
import { sessionCookieOptions, getCookieValue, getClientIp } from "@/lib/session";
import { validateCsrfToken, loginSchema, isThrottled } from "@/modules/auth";
import { validateSameOrigin } from "@/lib/session";

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 422 });
  }
  const origin = request.headers.get("origin");
  if (origin && !validateSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }
  const expectedCsrf = getCookieValue(request, "pr_csrf");
  if (!expectedCsrf || !validateCsrfToken(parsed.data.csrfToken, expectedCsrf)) {
    return NextResponse.json({ error: "Invalid CSRF" }, { status: 403 });
  }
  const { sqlite } = getDatabase();
  const accountKey = `${parsed.data.username.trim().toLowerCase()}:${getClientIp(request)}`;
  if (isThrottled(sqlite, accountKey)) {
    return NextResponse.json({ error: "Too many attempts" }, { status: 429, headers: { "Retry-After": "900" } });
  }
  const result = await authenticateOwner(sqlite, parsed.data.username, parsed.data.password, accountKey);
  if (!result) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set("pr_csrf", "", { httpOnly: false, sameSite: "lax", path: "/", maxAge: 0 });
  response.cookies.set("pr_session", result.token, sessionCookieOptions(request));
  return response;
}
