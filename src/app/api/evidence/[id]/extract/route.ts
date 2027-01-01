import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { withPostgresTransaction } from "@/db/postgres/pool";
import { isStageOwnerGateFailure, requireStageOwner } from "@/lib/stage-owner";
import { stageJson } from "@/lib/stage-http";
import { geminiStageErrorResponse } from "@/modules/gemini/errors";
import { extractStagingProfileWithGemini } from "@/modules/gemini/postgres";
import { getStagingGeminiRuntime } from "@/modules/gemini/runtime";

export const dynamic = "force-dynamic";

const uuid = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const gate = await requireStageOwner(request, { csrf: true });
  if (isStageOwnerGateFailure(gate)) return gate.response;
  const params = await context.params;
  const parsedId = uuid.safeParse(params.id);
  if (!parsedId.success) return stageJson({ error: "Evidence file not found." }, 404);

  const pool = getPostgresStagingPool();
  const evidence = await withPostgresTransaction(pool, gate.session, async (client) => {
    const file = await client.query<{ id: string; name: string }>(
      `SELECT id, name FROM evidence_files WHERE workspace_id = $1 AND id = $2`,
      [gate.session.workspaceId, parsedId.data],
    );
    if (!file.rows[0]) return null;
    const items = await client.query<{ id: string; text: string }>(
      `SELECT id, text
         FROM evidence_items
        WHERE workspace_id = $1 AND evidence_file_id = $2
        ORDER BY id
        LIMIT 60`,
      [gate.session.workspaceId, parsedId.data],
    );
    let text = "";
    for (const item of items.rows) {
      const next = `${text}\n\n${item.text}`;
      if (next.length > 8000) break;
      text = next;
    }
    return {
      name: file.rows[0].name,
      text: text.trim(),
      evidenceItemId: items.rows[0]?.id ?? null,
    };
  });
  if (!evidence) return stageJson({ error: "Evidence file not found." }, 404);
  if (!evidence.text || !evidence.evidenceItemId) {
    return stageJson(
      {
        error: "This file has no readable text to review yet. Add a fact yourself instead.",
        manualEntryAvailable: true,
      },
      422,
    );
  }

  try {
    const runtime = await getStagingGeminiRuntime();
    const description = `Evidence file: ${evidence.name}\n\n${evidence.text}`.slice(0, 8000);
    const result = await extractStagingProfileWithGemini(pool, gate.session, runtime, {
      description,
      requestId: `evidence-${randomUUID()}`,
      signal: request.signal,
      evidenceItemId: evidence.evidenceItemId,
    });
    return stageJson(result, result.replayed ? 200 : 201);
  } catch (error) {
    return geminiStageErrorResponse(error);
  }
}
