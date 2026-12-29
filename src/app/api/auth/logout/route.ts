import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDatabase } from "@/lib/db";
import { revokeSession } from "@/modules/auth";
import { sessionCookieOptions, validateMutationCsrf, getCookieValue, validateSameOrigin } from "@/lib/session";
import crypto from "node:crypto";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && !validateSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }
  const headerOk = validateMutationCsrf(request);
  let bodyOk = false;
  let csrfFromForm: string | null = null;
  try {
    const form = await request.clone().formData();
    csrfFromForm = form.get("csrfToken")?.toString() ?? null;
  } catch {}
  const expected = getCookieValue(request, "pr_csrf");
  if (csrfFromForm && expected) {
    const a = Buffer.from(csrfFromForm);
    const b = Buffer.from(expected);
    bodyOk = a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  if (!headerOk && !bodyOk) {
    return NextResponse.json({ error: "Invalid CSRF" }, { status: 403 });
  }
  const cookieStore = await cookies();
  const token = cookieStore.get("pr_session")?.value;
  if (token) {
    const { sqlite } = getDatabase();
    revokeSession(sqlite, token);
  }
  const response = NextResponse.json({ ok: true });
  const options = sessionCookieOptions(request);
  response.cookies.set("pr_session", "", { ...options, maxAge: 0 });
  return response;
}
