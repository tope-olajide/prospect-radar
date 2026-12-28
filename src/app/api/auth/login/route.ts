import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db";
import { authenticateOwner } from "@/modules/auth";

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const { sqlite } = getDatabase();
  const result = await authenticateOwner(sqlite, body.username ?? "", body.password ?? "", body.username ?? "anon");
  if (!result) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set("pr_session", result.token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
  });
  return response;
}
