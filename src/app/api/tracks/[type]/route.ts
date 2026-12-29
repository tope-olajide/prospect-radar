import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { upsertTrack } from "@/modules/tracks";
import { z } from "zod";

const trackTypes = ["career", "client", "project"] as const;

const trackPreferencesSchema = z.object({
  location: z.string().optional(),
  workMode: z.enum(["remote", "hybrid", "onsite"]).optional(),
  compensation: z.string().optional(),
  availability: z.string().optional(),
  industries: z.array(z.string()).optional(),
  exclusions: z.array(z.string()).optional(),
}).strict();

const trackSchema = z.object({
  active: z.boolean(),
  preferences: trackPreferencesSchema.optional(),
  scoringWeights: z.record(z.string(), z.number().nonnegative()).optional(),
  activationConfirmed: z.boolean().default(false),
});

export async function GET(request: Request, { params }: { params: Promise<{ type: string }> }) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { sqlite, workspaceId } = resolved;
  const { type } = await params;
  if (!["career", "client", "project"].includes(type)) {
    return NextResponse.json({ error: "Invalid track type" }, { status: 422 });
  }
  const id = `${workspaceId}:${type}`;
  const row = sqlite.prepare("SELECT * FROM tracks WHERE id = ?").get(id) as
    | { id: string; active: string; preferences_json: string; scoring_weights_json: string; search_strategy_json: string }
    | undefined;
  if (!row) return NextResponse.json({ found: false });
  return NextResponse.json({
    found: true,
    active: row.active === "1",
    preferences: JSON.parse(row.preferences_json || "{}"),
    scoringWeights: JSON.parse(row.scoring_weights_json || "{}"),
  });
}

export async function PUT(request: Request, { params }: { params: Promise<{ type: string }> }) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!validateMutationCsrf(request)) {
    return NextResponse.json({ error: "Invalid CSRF" }, { status: 403 });
  }
  const { sqlite, workspaceId } = resolved;
  const { type } = await params;
  if (!trackTypes.includes(type as (typeof trackTypes)[number])) {
    return NextResponse.json({ error: "Invalid track type" }, { status: 400 });
  }
  const body = await request.json().catch(() => ({}));
  const parsed = trackSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 422 });
  const weights = parsed.data.scoringWeights ?? {};
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  if (Object.keys(weights).length > 0 && total <= 0) {
    return NextResponse.json({ error: "Scoring weights must have a nonzero total" }, { status: 422 });
  }
  if (parsed.data.active && !parsed.data.activationConfirmed) {
    return NextResponse.json({ error: "Activation confirmation required" }, { status: 422 });
  }
  const id = upsertTrack(sqlite, {
    profileId: workspaceId,
    type: type as (typeof trackTypes)[number],
    active: parsed.data.active,
    preferences: parsed.data.preferences,
    scoringWeights: parsed.data.scoringWeights,
    activationConfirmed: parsed.data.activationConfirmed,
  });
  return NextResponse.json({ id, ok: true });
}
