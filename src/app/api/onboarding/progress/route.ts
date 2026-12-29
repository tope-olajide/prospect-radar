import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { sqlite, workspaceId } = resolved;
  const row = sqlite.prepare("SELECT step, data_json, completed FROM onboarding_progress WHERE workspace_id = ?").get(workspaceId) as { step: string; data_json: string; completed: number } | undefined;
  if (!row) return NextResponse.json({ step: "profile", data: {}, completed: false });
  return NextResponse.json({ step: row.step, data: JSON.parse(row.data_json), completed: row.completed === 1 });
}

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { sqlite, workspaceId } = resolved;
  if (!validateMutationCsrf(request)) {
    return NextResponse.json({ error: "Invalid CSRF" }, { status: 403 });
  }
  const body = await request.json().catch(() => ({}));
  const allowedSteps = ["profile", "tracks", "complete"];
  if (!allowedSteps.includes(body.step)) {
    return NextResponse.json({ error: "Invalid step" }, { status: 422 });
  }
  const step = body.step;
  if (body.data !== undefined && (typeof body.data !== "object" || body.data === null || Array.isArray(body.data))) {
    return NextResponse.json({ error: "Invalid data" }, { status: 422 });
  }
  const data = body.data && typeof body.data === "object" ? body.data : {};
  if (step === "complete") {
    const confirmedCount = sqlite.prepare("SELECT COUNT(*) as n FROM profile_facts WHERE profile_id = ? AND status = 'confirmed'").get(workspaceId) as { n: number };
    if (confirmedCount.n === 0) {
      return NextResponse.json({ error: "Profile review required" }, { status: 409 });
    }
  }
  if (step === "complete") {
    const existing = sqlite.prepare("SELECT step FROM onboarding_progress WHERE workspace_id = ?").get(workspaceId) as { step: string } | undefined;
    if (!existing || (existing.step !== "tracks" && existing.step !== "complete")) {
      return NextResponse.json({ error: "Invalid transition" }, { status: 409 });
    }
    const trackCount = sqlite.prepare("SELECT COUNT(*) as n FROM tracks WHERE profile_id = ? AND active = '1'").get(workspaceId) as { n: number };
    if (trackCount.n === 0) {
      return NextResponse.json({ error: "No active track" }, { status: 409 });
    }
  }
  const completed = body.completed === true && step === "complete" ? 1 : 0;
  const now = new Date().toISOString();
  sqlite.prepare(
    `INSERT INTO onboarding_progress (workspace_id, step, data_json, completed, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(workspace_id) DO UPDATE SET step=excluded.step, data_json=excluded.data_json, completed=excluded.completed, updated_at=excluded.updated_at`,
  ).run(workspaceId, step, JSON.stringify(data), completed, now);
  return NextResponse.json({ ok: true });
}
