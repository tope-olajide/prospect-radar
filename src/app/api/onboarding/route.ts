import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { onboardingSchema } from "@/modules/auth";
import { insertProfileFact } from "@/modules/profile";
import { upsertTrack } from "@/modules/tracks";

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { sqlite, workspaceId } = resolved;
  const profileId = workspaceId;
  if (!validateMutationCsrf(request)) {
    return NextResponse.json({ error: "Invalid CSRF" }, { status: 403 });
  }
  const body = await request.json().catch(() => ({}));
  const parsed = onboardingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 422 });
  }
  if (parsed.data.summary) {
    insertProfileFact(sqlite, {
      profileId,
      type: "summary",
      key: "summary",
      value: parsed.data.summary,
      sourceType: "manual",
      confidence: 1,
      status: "confirmed",
    });
  }
  if (parsed.data.trackType) {
    upsertTrack(sqlite, {
      profileId,
      type: parsed.data.trackType as "career" | "client" | "project" | "growth",
      active: true,
      preferences: parsed.data.preferences ?? {},
      activationConfirmed: true,
    });
  }
  return NextResponse.json({ ok: true });
}
