import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db";
import { resolveWorkspace } from "@/lib/authorization";
import { insertProfileFact } from "@/modules/profile";
import { z } from "zod";

const proposalSchema = z.object({
  description: z.string().min(1).max(4000),
});

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { sqlite, workspaceId } = resolved;
  const body = await request.json().catch(() => ({}));
  const parsed = proposalSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 422 });
  // Create a proposed fact from the description (manual fallback path).
  const id = insertProfileFact(sqlite, {
    profileId: workspaceId,
    type: "summary",
    key: "description",
    value: parsed.data.description,
    sourceType: "manual",
    confidence: 1,
    status: "proposed",
  });
  return NextResponse.json({ id, ok: true });
}
