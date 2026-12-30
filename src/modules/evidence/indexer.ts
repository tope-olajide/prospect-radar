import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { z } from "zod";
import { getConsent, verifySelectedFile } from "@/modules/box";
import {
  BoxGatewayError,
  type BoxClient,
  type BoxFile,
} from "@/integrations/box";
import { getProfile, insertProfileFact } from "@/modules/profile";
import {
  addEvidenceItem,
  evidenceFileHasActiveItems,
  upsertEvidenceFile,
} from "@/modules/evidence";
import { parseDocument, ParserError, type ParsedSegment } from "@/modules/evidence/parsers";
import { OcrError, runOcr } from "@/modules/evidence/ocr";
import {
  flagEvidenceVersionConflicts,
  linkFactEvidence,
} from "@/modules/evidence/lineage";

const payloadSchema = z.object({
  boxFileId: z.string().min(1).max(128),
  fileName: z.string().min(1).max(1000),
  boxVersion: z.string().min(1).max(128),
  expectedVersion: z.string().min(1).max(128).optional(),
});

export interface IndexedEvidenceResult {
  evidenceFileId: string;
  boxFileId: string;
  boxVersion: string;
  itemCount: number;
  proposedFactId: string | null;
  usedOcr: boolean;
  conflictsFlagged: number;
}

function extensionOf(fileName: string): string {
  const index = fileName.lastIndexOf(".");
  return index >= 0 ? fileName.slice(index + 1).toLowerCase() : "";
}

function isImageOnlyPdf(fileName: string, imageOnly?: boolean): boolean {
  return fileName.toLowerCase().endsWith(".pdf") && imageOnly === true;
}

function segmentType(segment: ParsedSegment, usedOcr: boolean): string {
  if (usedOcr) return "ocr";
  if ("page" in segment.location) return "pdf_page";
  if ("paragraph" in segment.location) return "docx_paragraph";
  if ("sheet" in segment.location) return "xlsx_row";
  if ("slide" in segment.location) return "pptx_slide";
  return "text_line";
}

function excerpt(text: string, length = 900): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > length ? `${clean.slice(0, length - 1)}…` : clean;
}

export async function processBoxIndexJob(
  sqlite: Database.Database,
  box: BoxClient,
  input: {
    workspaceId: string;
    payload: Record<string, unknown>;
  },
): Promise<IndexedEvidenceResult> {
  const payloadResult = payloadSchema.safeParse(input.payload);
  if (!payloadResult.success) {
    throw new Error("The indexing job is missing its Box file details.");
  }
  const payload = payloadResult.data;
  const consent = getConsent(sqlite, input.workspaceId);
  if (!consent) throw new Error("Box access has not been approved for this workspace.");
  if (!consent.selectedFileIds.includes(payload.boxFileId)) {
    throw new Error("That file is no longer selected for this workspace.");
  }

  const file = await verifySelectedFile(box, consent, payload.boxFileId);
  if (payload.expectedVersion && payload.expectedVersion !== file.versionId) {
    throw new BoxGatewayError(
      "BOX_NOT_FOUND",
      "The file has a newer Box version. Re-select it to index the latest version.",
    );
  }
  if (file.versionId !== payload.boxVersion) {
    throw new BoxGatewayError(
      "BOX_NOT_FOUND",
      "The file changed before it could be indexed. Re-select it to index the latest version.",
    );
  }
  const versions = await box.getFileVersions(file.id);
  if (!versions.some((version) => version.id === file.versionId)) {
    throw new BoxGatewayError(
      "BOX_INVALID_RESPONSE",
      "Box did not return the recorded version for this file.",
    );
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error("This file is larger than the 10 MB indexing limit.");
  }
  const download = await box.downloadFile(file.id, file.versionId);
  const actualSha1 = crypto.createHash("sha1").update(download.bytes).digest("hex");
  if (file.sha1 && file.sha1.toLowerCase() !== actualSha1) {
    throw new BoxGatewayError(
      "BOX_INVALID_RESPONSE",
      "The downloaded Box file did not match its recorded checksum.",
    );
  }

  let parsed = await parseDocument(file.name, download.bytes);
  let usedOcr = false;
  if (isImageOnlyPdf(file.name, parsed.imageOnly)) {
    if (!consent.ocrConsent) {
      throw new OcrError(
        "OCR_UNAVAILABLE",
        "This PDF contains no selectable text. Enable OCR consent to index it.",
        "Open the Box settings and approve OCR for image-only PDFs.",
      );
    }
    try {
      const ocr = await runOcr(download.bytes);
      parsed = {
        ...parsed,
        text: ocr.text,
        segments: ocr.pages
          .filter((page) => page.text.trim())
          .map((page) => ({ text: page.text, location: { page: page.page, ocr: "tesseract" } })),
        imageOnly: false,
      };
      usedOcr = true;
    } catch (error) {
      if (error instanceof OcrError) throw error;
      throw new OcrError("OCR_FAILED", "The image-only PDF could not be read with OCR.");
    }
  }

  let proposedFactId: string | null = null;
  let itemCount = 0;
  let evidenceFileId = "";
  let conflictsFlagged = 0;

  sqlite.transaction(() => {
    const fileId = upsertEvidenceFile(sqlite, {
      workspaceId: input.workspaceId,
      boxFileId: file.id,
      boxVersion: file.versionId,
      folderId: file.parentId ?? consent.rootFolderId,
      name: file.name,
      mime: file.mime,
      size: file.size,
      checksum: file.sha1 ?? actualSha1,
      status: "indexed",
    });
    evidenceFileId = fileId;
    if (!evidenceFileHasActiveItems(sqlite, evidenceFileId)) {
      const activeSegments = parsed.segments.filter((segment) => segment.text.trim());
      for (const segment of activeSegments) {
        addEvidenceItem(sqlite, {
          evidenceFileId,
          type: segmentType(segment, usedOcr),
          text: segment.text,
          sourceLocation: segment.location,
          confidence: usedOcr ? 0.6 : 1,
          contentHash: crypto.createHash("sha256").update(segment.text).digest("hex"),
        });
      }
      itemCount = activeSegments.length;
      if (activeSegments.length > 0) {
        const profile = getProfile(sqlite, input.workspaceId);
        if (profile) {
          const factKey = `Box evidence: ${file.name} (${file.versionId})`.slice(0, 220);
          const existing = sqlite
            .prepare(
              `SELECT f.id FROM profile_facts f JOIN profiles p ON p.id = f.profile_id
               WHERE p.workspace_id = ? AND f.key = ? AND f.source_type = 'box' LIMIT 1`,
            )
            .get(input.workspaceId, factKey) as { id: string } | undefined;
          if (existing) {
            proposedFactId = existing.id;
          } else {
            proposedFactId = insertProfileFact(sqlite, {
              profileId: profile.id,
              type: "summary",
              key: factKey,
              value: excerpt(activeSegments.map((segment) => segment.text).join(" ")),
              sourceType: "box",
              confidence: 0.65,
              status: "proposed",
            });
          }
          if (proposedFactId) {
            const firstSegment = activeSegments[0];
            const firstItem = sqlite
              .prepare(
                "SELECT id FROM evidence_items WHERE evidence_file_id = ? AND status = 'active' ORDER BY rowid LIMIT 1",
              )
              .get(evidenceFileId) as { id: string } | undefined;
            if (firstItem) {
              linkFactEvidence(sqlite, {
                workspaceId: input.workspaceId,
                profileFactId: proposedFactId,
                evidenceItemId: firstItem.id,
                evidenceFileId,
                boxVersion: file.versionId,
                relationship: "supports",
                sourceLocation: firstSegment.location,
              });
            }
          }
        }
      }
    } else {
      itemCount = (
        sqlite
          .prepare(
            "SELECT COUNT(*) AS count FROM evidence_items WHERE evidence_file_id = ? AND status = 'active'",
          )
          .get(evidenceFileId) as { count: number }
      ).count;
    }
    if (proposedFactId) {
      const maybeExisting = sqlite
        .prepare(
          `SELECT id FROM fact_evidence WHERE workspace_id = ? AND profile_fact_id = ?
           AND evidence_file_id = ? LIMIT 1`,
        )
        .get(input.workspaceId, proposedFactId, evidenceFileId);
      if (!maybeExisting) {
        const firstItem = sqlite
          .prepare(
            "SELECT id FROM evidence_items WHERE evidence_file_id = ? AND status = 'active' ORDER BY rowid LIMIT 1",
          )
          .get(evidenceFileId) as { id: string } | undefined;
        if (firstItem) {
          linkFactEvidence(sqlite, {
            workspaceId: input.workspaceId,
            profileFactId: proposedFactId,
            evidenceItemId: firstItem.id,
            evidenceFileId,
            boxVersion: file.versionId,
            relationship: "supports",
            sourceLocation: null,
          });
        }
      }
    }
  })();

  if (evidenceFileId) {
    conflictsFlagged = flagEvidenceVersionConflicts(sqlite, {
      workspaceId: input.workspaceId,
      boxFileId: file.id,
      newEvidenceFileId: evidenceFileId,
      newBoxVersion: file.versionId,
    });
  }

  return {
    evidenceFileId,
    boxFileId: file.id,
    boxVersion: file.versionId,
    itemCount,
    proposedFactId,
    usedOcr,
    conflictsFlagged,
  };
}

export { extensionOf };
