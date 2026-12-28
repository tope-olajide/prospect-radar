import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDatabase } from "@/lib/db";
import { validateSession } from "@/modules/auth";
import { insertProfileFact } from "@/modules/profile";
import { upsertTrack } from "@/modules/tracks";

export async function POST(request: Request) {
  const cookieStore = await cookies();
  const token = cookieStore.get("pr_session")?.value;
  const { sqlite } = getDatabase();
  const session = token ? validateSession(sqlite, token) : null;
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const profileId = session.workspaceId;
  if (body.summary) {
    insertProfileFact(sqlite, {
      profileId,
      type: "summary",
      key: "summary",
      value: body.summary,
      sourceType: "manual",
      confidence: 1,
      status: "confirmed",
    });
  }
  if (body.trackType) {
    upsertTrack(sqlite, {
      profileId,
      type: body.trackType,
      active: true,
      preferences: body.preferences ?? {},
      activationConfirmed: true,
    });
  }
  return NextResponse.json({ ok: true });
}
