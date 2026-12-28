import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDatabase } from "@/lib/db";
import { revokeSession } from "@/modules/auth";

export async function POST() {
  const cookieStore = await cookies();
  const token = cookieStore.get("pr_session")?.value;
  if (token) {
    const { sqlite } = getDatabase();
    revokeSession(sqlite, token);
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.delete("pr_session");
  return response;
}
