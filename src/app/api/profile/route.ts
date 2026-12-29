import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db";
import { resolveWorkspace } from "@/lib/authorization";
import { listProfileFacts } from "@/modules/profile";

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { sqlite, workspaceId } = resolved;
  const facts = listProfileFacts(sqlite, workspaceId);
  return NextResponse.json({ facts });
}
