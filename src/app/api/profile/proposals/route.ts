import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { insertProfileFact } from "@/modules/profile";
import { extractProfile } from "@/integrations/gemini";
import { z } from "zod";

const proposalSchema = z.object({
  description: z.string().min(1).max(4000),
  consent: z.boolean().default(false),
});

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!validateMutationCsrf(request)) {
    return NextResponse.json({ error: "Invalid CSRF" }, { status: 403 });
  }
  const { sqlite, workspaceId } = resolved;
  const body = await request.json().catch(() => ({}));
  const parsed = proposalSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 422 });
  if (!parsed.data.consent) {
    // Manual entry path: no model processing. Create a single manual fact.
    const id = insertProfileFact(sqlite, {
      profileId: workspaceId,
      type: "summary",
      key: "description",
      value: parsed.data.description,
      sourceType: "manual",
      confidence: 1,
      status: "proposed",
    });
    return NextResponse.json({ ids: [id], ok: true });
  }
  const modelAvailable = process.env.PROSPECT_RADAR_GEMINI_AVAILABLE === "true";
  let facts;
  try {
    const result = extractProfile(parsed.data.description, true, modelAvailable);
    facts = result.facts;
  } catch {
    facts = [{ type: "summary", key: "description", value: parsed.data.description, confidence: 0.5 }];
  }
  const ids: string[] = [];
  for (const f of facts) {
    const id = insertProfileFact(sqlite, {
      profileId: workspaceId,
      type: f.type,
      key: f.key,
      value: f.value,
      sourceType: modelAvailable ? "gemini" : "manual",
      confidence: f.confidence,
      status: "proposed",
    });
    ids.push(id);
  }
  return NextResponse.json({ ids, ok: true });
}
