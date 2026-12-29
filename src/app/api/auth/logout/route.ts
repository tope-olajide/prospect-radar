import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDatabase } from "@/lib/db";
import { revokeSession } from "@/modules/auth";
import { sessionCookieOptions, validateMutationCsrf } from "@/lib/session";

export async function POST(request: Request) {
  if (!validateMutationCsrf(request)) {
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
