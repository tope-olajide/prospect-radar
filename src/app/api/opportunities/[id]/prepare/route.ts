import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { getProfile } from "@/modules/profile";
import {
  PreparationError,
  createPacket,
  listPackets,
  updatePacketSelection,
} from "@/modules/preparation";
import {
  createManualDraft,
  generateDocument,
} from "@/modules/preparation/generate";
import { listDocuments } from "@/modules/documents";

export const dynamic = "force-dynamic";

const documentType = z.enum([
  "resume",
  "cover_letter",
  "application_answers",
  "company_brief",
  "outreach",
  "discovery_questions",
  "follow_up",
  "proposal",
]);

const createSchema = z.object({
  action: z.literal("create_packet"),
  documentTypes: z.array(documentType).min(1).max(8).optional(),
  selectedEvidenceIds: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
  reusePacketId: z.string().trim().min(1).max(200).optional(),
});

const updateSchema = z.object({
  action: z.literal("update_packet"),
  packetId: z.string().trim().min(1).max(200),
  expectedVersion: z.number().int().positive(),
  selectedEvidenceIds: z.array(z.string().trim().min(1).max(200)).max(100),
});

const generateSchema = z.object({
  action: z.literal("generate"),
  packetId: z.string().trim().min(1).max(200),
  documentType,
});

const manualSchema = z.object({
  action: z.literal("manual_draft"),
  packetId: z.string().trim().min(1).max(200),
  documentType,
});

const bodySchema = z.union([createSchema, updateSchema, generateSchema, manualSchema]);

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to prepare this opportunity.");
  const { id } = await params;
  const opportunity = resolved.sqlite
    .prepare("SELECT * FROM opportunities WHERE id = ? AND workspace_id = ?")
    .get(id, resolved.workspaceId);
  if (!opportunity) return apiError(404, "OPPORTUNITY_NOT_FOUND", "That opportunity is not available.");
  return apiJson({
    opportunity,
    packets: listPackets(resolved.sqlite, resolved.workspaceId, id),
    documents: listDocuments(resolved.sqlite, resolved.workspaceId, id),
    profile: getProfile(resolved.sqlite, resolved.workspaceId),
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to prepare this opportunity.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const { id } = await params;
  const body = await request.json().catch(() => null);
  const rawAction = body && typeof body === "object" ? (body as Record<string, unknown>).action : undefined;
  const parsed = bodySchema.safeParse(
    rawAction === undefined ? { ...(body as Record<string, unknown>), action: "create_packet" } : body,
  );
  if (!parsed.success) {
    return apiError(422, "INVALID_INPUT", "Check the preparation request and try again.");
  }
  try {
    if (parsed.data.action === "create_packet") {
      const packet = createPacket(resolved.sqlite, {
        workspaceId: resolved.workspaceId,
        opportunityId: id,
        documentTypes: parsed.data.documentTypes,
        selectedEvidenceIds: parsed.data.selectedEvidenceIds,
        reusePacketId: parsed.data.reusePacketId,
      });
      return apiJson({ packet }, 201);
    }
    if (parsed.data.action === "update_packet") {
      const packet = updatePacketSelection(resolved.sqlite, {
        workspaceId: resolved.workspaceId,
        packetId: parsed.data.packetId,
        expectedVersion: parsed.data.expectedVersion,
        selectedEvidenceIds: parsed.data.selectedEvidenceIds,
      });
      return apiJson({ packet }, 201);
    }
    if (parsed.data.action === "manual_draft") {
      const document = createManualDraft(resolved.sqlite, {
        workspaceId: resolved.workspaceId,
        opportunityId: id,
        packetId: parsed.data.packetId,
        documentType: parsed.data.documentType,
      });
      return apiJson({ document }, 201);
    }
    const profile = getProfile(resolved.sqlite, resolved.workspaceId);
    const document = await generateDocument(resolved.sqlite, {
      workspaceId: resolved.workspaceId,
      opportunityId: id,
      packetId: parsed.data.packetId,
      documentType: parsed.data.documentType,
      consent: profile?.aiProcessingConsent ?? false,
    });
    return apiJson({ document }, 201);
  } catch (error) {
    if (error instanceof PreparationError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
}
