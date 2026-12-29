import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db";
import { resolveWorkspace } from "@/lib/authorization";
import { onboardingSchema } from "@/modules/auth";
import { insertProfileFact } from "@/modules/profile";
import { upsertTrack } from "@/modules/tracks";

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { sqlite, workspaceId } = resolved;
  const profileId = workspaceId;
  const body = await request.json().catch(() => ({}));
  const parsed = onboardingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 422 });
  }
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
