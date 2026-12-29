import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db";
import { resolveWorkspace } from "@/lib/authorization";
import { searchEvidence } from "@/modules/evidence";

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { sqlite, workspaceId } = resolved;
  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const results = searchEvidence(sqlite, workspaceId, q);
  return NextResponse.json({ results });
}
