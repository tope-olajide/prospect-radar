import crypto from "node:crypto";
import { z } from "zod";
import { apiError } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import {
  exportDocument,
  requireApproval,
} from "@/modules/documents";
import { PreparationError } from "@/modules/preparation";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    format: z.enum(["txt", "docx"]),
    expectedRevision: z.number().int().positive(),
  })
  .strict();

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to export this document.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Choose txt or docx export.");
  const { id } = await params;
  try {
    const { document, approval } = requireApproval(resolved.sqlite, {
      workspaceId: resolved.workspaceId,
      documentId: id,
      revision: parsed.data.expectedRevision,
      action: "export",
      destination: `export:${parsed.data.format}`,
    });
    const exported = await exportDocument({ document, format: parsed.data.format });
    resolved.sqlite
      .prepare(
        `INSERT INTO activities
          (id, workspace_id, type, text, source_attribution, created_at, opportunity_id,
           delivery_state, metadata_json, actor_source)
         VALUES (?, ?, 'document_exported', ?, 'owner', ?, ?, 'internal', ?, 'preparation_studio')`,
      )
      .run(
        crypto.randomUUID(),
        resolved.workspaceId,
        `Exported ${document.type} revision ${document.revision} as ${parsed.data.format}. Export is not a submission.`,
        new Date().toISOString(),
        document.opportunityId,
        JSON.stringify({
          documentId: document.id,
          revision: document.revision,
          format: parsed.data.format,
          approvalId: approval.id,
        }),
      );
    return new Response(exported.bytes as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": exported.contentType,
        "Content-Disposition": `attachment; filename="${exported.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof PreparationError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
}
