import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { confirmFact, rejectFact } from "@/modules/profile";
import { z } from "zod";

const decisionSchema = z.object({
  decision: z.enum(["confirm", "reject", "edit"]),
  editedValue: z.unknown().optional(),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { sqlite, workspaceId } = resolved;
  if (!validateMutationCsrf(request)) {
    return NextResponse.json({ error: "Invalid CSRF" }, { status: 403 });
  }
  const { id } = await params;
  // verify ownership
  const row = sqlite.prepare("SELECT profile_id, status, type FROM profile_facts WHERE id = ?").get(id) as { profile_id: string; status: string; type: string } | undefined;
  if (!row || row.profile_id !== workspaceId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (row.status !== "proposed") {
    return NextResponse.json({ error: "Invalid transition" }, { status: 409 });
  }
  const body = await request.json().catch(() => ({}));
  const parsed = decisionSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 422 });
  if (parsed.data.decision === "edit") {
    if (parsed.data.editedValue === undefined || parsed.data.editedValue === null) {
      return NextResponse.json({ error: "editedValue required" }, { status: 422 });
    }
    const v = parsed.data.editedValue;
    if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") {
      return NextResponse.json({ error: "editedValue must be string, number, or boolean" }, { status: 422 });
    }
  }
  if (parsed.data.decision === "confirm") {
    confirmFact(sqlite, id);
  } else if (parsed.data.decision === "edit") {
    confirmFact(sqlite, id, parsed.data.editedValue);
  } else {
    rejectFact(sqlite, id);
  }
  return NextResponse.json({ ok: true });
}
