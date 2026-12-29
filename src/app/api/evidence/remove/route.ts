import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db";
import { resolveWorkspace } from "@/lib/authorization";
import { removeEvidenceEntry } from "@/modules/evidence";

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { sqlite, workspaceId } = resolved;
  const body = await request.json().catch(() => ({}));
  removeEvidenceEntry(sqlite, body.id, workspaceId);
  return NextResponse.json({ ok: true });
}
