import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db";
import { resolveWorkspace } from "@/lib/authorization";
import { JobStore } from "@/jobs/worker";

const store = new JobStore(new Map());

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { sqlite, workspaceId } = resolved;
  const body = await request.json().catch(() => ({}));
  const job = store.enqueue({ id: `scan-${Date.now()}`, type: "scan", workspaceId });
  return NextResponse.json({ runId: job.id, status: job.status }, { status: 202 });
}
