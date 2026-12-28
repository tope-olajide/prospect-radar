import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDatabase } from "@/lib/db";
import { validateSession } from "@/modules/auth";
import { searchEvidence } from "@/modules/evidence";

export async function GET(request: Request) {
  const cookieStore = await cookies();
  const token = cookieStore.get("pr_session")?.value;
  const { sqlite } = getDatabase();
  const session = token ? validateSession(sqlite, token) : null;
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const results = searchEvidence(sqlite, session.workspaceId, q);
  return NextResponse.json({ results });
}
