import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db";
import { resolveWorkspace } from "@/lib/authorization";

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
  const body = await request.json().catch(() => ({}));
  const step = typeof body.step === "string" ? body.step : "profile";
  const data = body.data ?? {};
  const completed = body.completed === true ? 1 : 0;
  const now = new Date().toISOString();
  sqlite.prepare(
    `INSERT INTO onboarding_progress (workspace_id, step, data_json, completed, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(workspace_id) DO UPDATE SET step=excluded.step, data_json=excluded.data_json, completed=excluded.completed, updated_at=excluded.updated_at`,
  ).run(workspaceId, step, JSON.stringify(data), completed, now);
  return NextResponse.json({ ok: true });
}
