import type Database from "better-sqlite3";
import {
  GROUNDED_PROMPT_VERSION,
  ProfileExtractionError,
  generateGroundedContent,
  type GeminiTransport,
  type GroundedContextItem,
} from "@/integrations/gemini";
import type { DiscoveredConnector } from "@/integrations/gateway";
import {
  PreparationError,
  documentTypesForTrack,
  getPacket,
  type DocumentType,
  type EvidencePacket,
  type TrackType,
} from "@/modules/preparation";
import {
  createDocument,
  type DocumentEvidenceReference,
  type GeneratedDocument,
} from "@/modules/documents";
import { listSignals } from "@/modules/signals";

export interface GenerateDocumentInput {
  workspaceId: string;
  opportunityId: string;
  packetId: string;
  documentType: DocumentType;
  consent: boolean;
  model?: string;
  transport?: GeminiTransport | null;
  discover?: () => Promise<DiscoveredConnector>;
}

interface OpportunityGenerationContext {
  title: string;
  trackType: TrackType;
  context: GroundedContextItem[];
}

function opportunityForGeneration(
  sqlite: Database.Database,
  workspaceId: string,
  opportunityId: string,
): OpportunityGenerationContext {
  const row = sqlite
    .prepare(
      `SELECT title, type, organization, description, deadline_at, submission_rules
       FROM opportunities WHERE id = ? AND workspace_id = ?`,
    )
    .get(opportunityId, workspaceId) as
    | {
        title: string;
        type: string;
        organization: string | null;
        description: string | null;
        deadline_at: string | null;
        submission_rules: string | null;
      }
    | undefined;
  if (!row) throw new PreparationError("OPPORTUNITY_NOT_FOUND", "That opportunity is not available.", 404);
  const trackType = (["career", "client", "project"].includes(row.type) ? row.type : "career") as TrackType;
  const published = [
    row.organization ? `Organization: ${row.organization}` : null,
    row.description ? `Description: ${row.description}` : null,
    row.deadline_at ? `Deadline: ${row.deadline_at}` : null,
    row.submission_rules ? `Submission rules: ${row.submission_rules}` : null,
  ].filter(Boolean);
  const signals = listSignals(sqlite, workspaceId, opportunityId).map((signal) => ({
    ref: `signal:${signal.id}`,
    kind: signal.kind,
    title: signal.title,
    text: [
      signal.excerpt,
      signal.serviceFit.length ? `Service fit: ${signal.serviceFit.join("; ")}` : null,
      signal.discoveryQuestion ? `Suggested discovery question: ${signal.discoveryQuestion}` : null,
    ]
      .filter(Boolean)
      .join("\n"),
    sourceUrl: signal.sourceUrl,
  }));
  return {
    title: row.title,
    trackType,
    context: [
      {
        ref: `opportunity:${opportunityId}`,
        kind: "published_opportunity",
        title: "Published opportunity details",
        text: published.join("\n") || "No published details beyond the title.",
      },
      ...signals,
    ],
  };
}

function evidenceReferences(packet: EvidencePacket): DocumentEvidenceReference[] {
  return packet.claims.map((claim) => ({
    factId: claim.factId,
    evidenceItemId: claim.evidenceItemId,
    evidenceFileId: claim.evidenceFileId,
    boxFileId: claim.boxFileId,
    boxVersion: claim.boxVersion,
    sourceLocation: claim.sourceLocation,
    reason: claim.reason,
  }));
}

function assertPacketForDocument(
  sqlite: Database.Database,
  workspaceId: string,
  opportunityId: string,
  packetId: string,
): { packet: EvidencePacket; opportunity: OpportunityGenerationContext } {
  const packet = getPacket(sqlite, workspaceId, packetId);
  if (!packet) throw new PreparationError("PACKET_NOT_FOUND", "That evidence packet is not available.", 404);
  if (packet.opportunityId !== opportunityId) {
    throw new PreparationError(
      "PACKET_MISMATCH",
      "That packet was prepared for a different opportunity. Re-evaluate the packet before reusing it.",
    );
  }
  const opportunity = opportunityForGeneration(sqlite, workspaceId, opportunityId);
  return { packet, opportunity };
}

function assertDocumentType(trackType: TrackType, documentType: string): asserts documentType is DocumentType {
  if (!documentTypesForTrack(trackType).includes(documentType as DocumentType)) {
    throw new PreparationError(
      "INVALID_DOCUMENT_TYPE",
      `That document type is not available for this track. Supported types: ${documentTypesForTrack(trackType).join(", ")}.`,
    );
  }
}

function formatGroundedContent(input: {
  title: string;
  sections: Array<{ heading: string; text: string; evidenceRefs: string[] }>;
  missingInformation: string[];
}): string {
  const sections = input.sections.map(
    (section) =>
      `## ${section.heading}\n\n${section.text}\n\nEvidence: ${section.evidenceRefs.join(", ")}`,
  );
  const missing =
    input.missingInformation.length > 0
      ? `\n## Missing information\n\n${input.missingInformation.map((item) => `- ${item}`).join("\n")}`
      : "";
  return `# ${input.title}\n\n${sections.join("\n\n")}${missing}\n`;
}

export function manualDraftContent(
  packet: EvidencePacket,
  documentType: DocumentType,
  context: GroundedContextItem[] = [],
): string {
  const labels: Record<DocumentType, string> = {
    resume: "Resume",
    cover_letter: "Cover letter",
    application_answers: "Application answers",
    company_brief: "Company brief",
    outreach: "Outreach",
    discovery_questions: "Discovery questions",
    follow_up: "Follow-up",
    proposal: "Proposal",
  };
  const claims = packet.claims.length > 0
    ? packet.claims.map((claim) => `- ${claim.label}\n  Evidence: ${claim.factId}`).join("\n")
    : "- No confirmed evidence has been selected. Add confirmed facts before finalizing this draft.";
  const gaps = packet.gaps.length > 0
    ? `\n## Gaps to confirm\n\n${packet.gaps.map((gap) => `- ${gap.requirement}: ${gap.reason}`).join("\n")}`
    : "";
  const opportunityContext = context.length > 0
    ? `\n## Opportunity context\n\n${context.map((item) => {
        const source = item.sourceUrl ? ` — source: ${item.sourceUrl}` : "";
        const hypothesis = item.kind === "inferred_need" ? " (hypothesis; an inferred need, not a confirmed request)" : "";
        return `- [${item.ref}] ${item.title}${hypothesis}${source}\n  ${item.text.replace(/\n/g, "\n  ")}`;
      }).join("\n")}`
    : "";
  return `# ${labels[documentType]}\n\n## Confirmed source material\n\n${claims}${opportunityContext}${gaps}\n`;
}

export async function generateDocument(
  sqlite: Database.Database,
  input: GenerateDocumentInput,
): Promise<GeneratedDocument> {
  const { packet, opportunity } = assertPacketForDocument(
    sqlite,
    input.workspaceId,
    input.opportunityId,
    input.packetId,
  );
  assertDocumentType(opportunity.trackType, input.documentType);
  if (packet.claims.length === 0) {
    throw new PreparationError(
      "INSUFFICIENT_EVIDENCE",
      "Add at least one confirmed evidence claim before asking the model to generate a draft.",
    );
  }
  const allowedRefs = new Set(packet.claims.map((claim) => claim.factId));
  let generated;
  try {
    generated = await generateGroundedContent({
      documentType: input.documentType,
      opportunityTitle: opportunity.title,
      requirements: packet.requirements,
      facts: packet.claims.map((claim) => ({
        ref: claim.factId,
        label: claim.label,
        value: claim.value,
      })),
      context: opportunity.context,
      consent: input.consent,
      model: input.model,
      transport: input.transport,
      discover: input.discover,
    });
  } catch (error) {
    if (error instanceof ProfileExtractionError) {
      const code =
        error.code === "CONSENT_REQUIRED"
          ? "MODEL_CONSENT_REQUIRED"
          : error.code === "MODEL_OUTPUT_INVALID"
            ? "MODEL_OUTPUT_INVALID"
            : "MODEL_UNAVAILABLE";
      throw new PreparationError(code, error.message, error.code === "MODEL_UNAVAILABLE" ? 503 : 422);
    }
    throw error;
  }
  const unsupported = generated.sections.flatMap((section) =>
    section.evidenceRefs.filter((ref) => !allowedRefs.has(ref)),
  );
  if (unsupported.length > 0) {
    throw new PreparationError(
      "UNSUPPORTED_CLAIMS",
      `The model cited evidence that is not in this packet (${[...new Set(unsupported)].join(", ")}). The draft was not saved.`,
    );
  }
  const allowedContextRefs = new Set(opportunity.context.map((item) => item.ref));
  const citedContextRefs = generated.sections.flatMap((section) =>
    [...section.text.matchAll(/\[((?:signal|opportunity):[^\]]+)\]/g)].map((match) => match[1]),
  );
  const unknownContextRefs = citedContextRefs.filter((ref) => !allowedContextRefs.has(ref));
  if (unknownContextRefs.length > 0) {
    throw new PreparationError(
      "UNSUPPORTED_CLAIMS",
      `The model cited an observation that is not stored for this opportunity (${[...new Set(unknownContextRefs)].join(", ")}). The draft was not saved.`,
    );
  }
  const content = formatGroundedContent(generated);
  return createDocument(sqlite, {
    workspaceId: input.workspaceId,
    opportunityId: input.opportunityId,
    packetId: packet.id,
    type: input.documentType,
    content,
    templateVersion: "grounded-v1",
    promptVersion: GROUNDED_PROMPT_VERSION,
    evidenceRefs: evidenceReferences(packet),
  });
}

export function createManualDraft(
  sqlite: Database.Database,
  input: { workspaceId: string; opportunityId: string; packetId: string; documentType: DocumentType },
): GeneratedDocument {
  const { packet, opportunity } = assertPacketForDocument(
    sqlite,
    input.workspaceId,
    input.opportunityId,
    input.packetId,
  );
  assertDocumentType(opportunity.trackType, input.documentType);
  return createDocument(sqlite, {
    workspaceId: input.workspaceId,
    opportunityId: input.opportunityId,
    packetId: packet.id,
    type: input.documentType,
    content: manualDraftContent(packet, input.documentType, opportunity.context),
    templateVersion: "manual-v1",
    promptVersion: "manual-v1",
    evidenceRefs: evidenceReferences(packet),
  });
}
