import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDatabase } from "@/lib/db";
import { validateSession } from "@/modules/auth";
import { removeEvidenceEntry } from "@/modules/evidence";

export async function POST(request: Request) {
  const cookieStore = await cookies();
  const token = cookieStore.get("pr_session")?.value;
  const { sqlite } = getDatabase();
  const session = token ? validateSession(sqlite, token) : null;
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  removeEvidenceEntry(sqlite, body.id);
  return NextResponse.json({ ok: true });
}
