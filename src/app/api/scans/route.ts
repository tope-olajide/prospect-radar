import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDatabase } from "@/lib/db";
import { validateSession } from "@/modules/auth";
import { JobStore } from "@/jobs/worker";

const store = new JobStore(new Map());

export async function POST(request: Request) {
  const cookieStore = await cookies();
  const token = cookieStore.get("pr_session")?.value;
  const { sqlite } = getDatabase();
  const session = token ? validateSession(sqlite, token) : null;
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const job = store.enqueue({ id: `scan-${Date.now()}`, type: "scan", workspaceId: session.workspaceId });
  return NextResponse.json({ runId: job.id, status: job.status }, { status: 202 });
}
