import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { Document, HeadingLevel, Packer, Paragraph } from "docx";
import { PreparationError, type DocumentType } from "@/modules/preparation";

export type DocumentStatus = "draft" | "reviewed" | "approved";
export type ApprovalAction = "export" | "save_box";

export interface DocumentEvidenceReference {
  factId: string;
  evidenceItemId: string;
  evidenceFileId: string;
  boxFileId: string;
  boxVersion: string;
  sourceLocation: unknown;
  reason: string;
}

export interface DocumentRevision {
  id: string;
  documentId: string;
  workspaceId: string;
  version: number;
  content: string;
  status: string;
  promptVersion: string;
  evidenceRefs: DocumentEvidenceReference[];
  contentHash: string;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface DocumentApproval {
  id: string;
  workspaceId: string;
  documentId: string;
  revision: number;
  payloadHash: string;
  destination: string;
  action: ApprovalAction;
  approvedAt: string;
  approvedBy: string;
  source: string;
}

export interface DocumentBoxUpload {
  id: string;
  documentId: string;
  revision: number;
  destinationFolderId: string;
  filename: string;
  contentHash: string;
  status: "intent" | "uploading" | "completed" | "uncertain" | "failed";
  boxFileId: string | null;
  boxVersion: string | null;
  errorCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GeneratedDocument {
  id: string;
  workspaceId: string;
  opportunityId: string;
  packetId: string | null;
  type: string;
  revision: number;
  content: string;
  status: string;
  templateVersion: string;
  createdAt: string;
  updatedAt: string;
  currentRevision: DocumentRevision;
  approvals: DocumentApproval[];
  uploads: DocumentBoxUpload[];
}

export class DocumentError extends PreparationError {
  constructor(code: string, message: string, status = 422) {
    super(code, message, status);
    this.name = "DocumentError";
  }
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string") return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function contentHash(content: string): string {
  return crypto.createHash("sha256").update(content).digest("hex");
}

export function revisionPayloadHash(input: {
  documentId: string;
  revision: number;
  content: string;
  destination: string;
  action: ApprovalAction;
}): string {
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        action: input.action,
        content: input.content,
        destination: input.destination,
        documentId: input.documentId,
        revision: input.revision,
      }),
    )
    .digest("hex");
}

function toRevision(row: Record<string, unknown>): DocumentRevision {
  return {
    id: String(row.id),
    documentId: String(row.document_id),
    workspaceId: String(row.workspace_id ?? ""),
    version: Number(row.version),
    content: String(row.content),
    status: String(row.status),
    promptVersion: String(row.prompt_version ?? "manual-v1"),
    evidenceRefs: parseJson<DocumentEvidenceReference[]>(row.evidence_refs_json, []),
    contentHash: String(row.content_hash ?? contentHash(String(row.content))),
    reviewNote: typeof row.review_note === "string" ? row.review_note : null,
    reviewedAt: typeof row.reviewed_at === "string" ? row.reviewed_at : null,
    createdAt: String(row.created_at),
  };
}

function toApproval(row: Record<string, unknown>): DocumentApproval {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    documentId: String(row.document_id),
    revision: Number(row.revision),
    payloadHash: String(row.payload_hash),
    destination: String(row.destination),
    action: row.action as ApprovalAction,
    approvedAt: String(row.approved_at),
    approvedBy: String(row.approved_by),
    source: String(row.source),
  };
}

function toUpload(row: Record<string, unknown>): DocumentBoxUpload {
  return {
    id: String(row.id),
    documentId: String(row.document_id),
    revision: Number(row.revision),
    destinationFolderId: String(row.destination_folder_id),
    filename: String(row.filename),
    contentHash: String(row.content_hash),
    status: row.status as DocumentBoxUpload["status"],
    boxFileId: typeof row.box_file_id === "string" ? row.box_file_id : null,
    boxVersion: typeof row.box_version === "string" ? row.box_version : null,
    errorCode: typeof row.error_code === "string" ? row.error_code : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function documentRow(
  sqlite: Database.Database,
  workspaceId: string,
  documentId: string,
): Record<string, unknown> {
  const row = sqlite
    .prepare("SELECT * FROM generated_documents WHERE id = ? AND workspace_id = ?")
    .get(documentId, workspaceId) as Record<string, unknown> | undefined;
  if (!row) throw new DocumentError("DOCUMENT_NOT_FOUND", "That document is not available.", 404);
  if (!row.opportunity_id) {
    throw new DocumentError("DOCUMENT_OPPORTUNITY_MISSING", "The document is not linked to an accessible opportunity.", 404);
  }
  const opportunity = sqlite
    .prepare("SELECT id FROM opportunities WHERE id = ? AND workspace_id = ?")
    .get(String(row.opportunity_id), workspaceId);
  if (!opportunity) throw new DocumentError("DOCUMENT_NOT_FOUND", "That document is not available.", 404);
  return row;
}

function getRevisionRow(
  sqlite: Database.Database,
  workspaceId: string,
  documentId: string,
  version: number,
): Record<string, unknown> | undefined {
  return sqlite
    .prepare(
      `SELECT * FROM document_revisions
       WHERE document_id = ? AND workspace_id = ? AND version = ?`,
    )
    .get(documentId, workspaceId, version) as Record<string, unknown> | undefined;
}

export function getDocument(
  sqlite: Database.Database,
  workspaceId: string,
  documentId: string,
): GeneratedDocument | null {
  const row = sqlite
    .prepare("SELECT * FROM generated_documents WHERE id = ? AND workspace_id = ?")
    .get(documentId, workspaceId) as Record<string, unknown> | undefined;
  if (!row) return null;
  if (!row.opportunity_id) return null;
  const opportunity = sqlite
    .prepare("SELECT id FROM opportunities WHERE id = ? AND workspace_id = ?")
    .get(String(row.opportunity_id), workspaceId);
  if (!opportunity) return null;
  const revisionRow = getRevisionRow(sqlite, workspaceId, documentId, Number(row.revision));
  if (!revisionRow) return null;
  const approvals = (
    sqlite
      .prepare(
        `SELECT * FROM document_approvals WHERE workspace_id = ? AND document_id = ?
         ORDER BY created_at DESC, rowid DESC`,
      )
      .all(workspaceId, documentId) as Array<Record<string, unknown>>
  ).map(toApproval);
  const uploads = (
    sqlite
      .prepare(
        `SELECT * FROM document_box_uploads WHERE workspace_id = ? AND document_id = ?
         ORDER BY created_at DESC, rowid DESC`,
      )
      .all(workspaceId, documentId) as Array<Record<string, unknown>>
  ).map(toUpload);
  return {
    id: String(row.id),
    workspaceId,
    opportunityId: String(row.opportunity_id),
    packetId: typeof row.packet_id === "string" ? row.packet_id : null,
    type: String(row.type),
    revision: Number(row.revision),
    content: String(row.content),
    status: String(row.status),
    templateVersion: String(row.template_version ?? "manual-v1"),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    currentRevision: toRevision(revisionRow),
    approvals,
    uploads,
  };
}

export function listDocuments(
  sqlite: Database.Database,
  workspaceId: string,
  opportunityId?: string,
): GeneratedDocument[] {
  const rows = (
    opportunityId
      ? sqlite
          .prepare(
            `SELECT id FROM generated_documents
             WHERE workspace_id = ? AND opportunity_id = ? ORDER BY updated_at DESC, created_at DESC`,
          )
          .all(workspaceId, opportunityId)
      : sqlite
          .prepare(
            `SELECT id FROM generated_documents WHERE workspace_id = ? ORDER BY updated_at DESC, created_at DESC`,
          )
          .all(workspaceId)
  ) as Array<{ id: string }>;
  return rows
    .map((row) => getDocument(sqlite, workspaceId, row.id))
    .filter((document): document is GeneratedDocument => Boolean(document));
}

export function listRevisions(
  sqlite: Database.Database,
  workspaceId: string,
  documentId: string,
): DocumentRevision[] {
  documentRow(sqlite, workspaceId, documentId);
  return (
    sqlite
      .prepare(
        `SELECT * FROM document_revisions WHERE workspace_id = ? AND document_id = ?
         ORDER BY version`,
      )
      .all(workspaceId, documentId) as Array<Record<string, unknown>>
  ).map(toRevision);
}

export function createDocument(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    opportunityId: string;
    packetId: string | null;
    type: DocumentType;
    content: string;
    templateVersion: string;
    promptVersion: string;
    evidenceRefs: DocumentEvidenceReference[];
  },
): GeneratedDocument {
  const opportunity = sqlite
    .prepare("SELECT id FROM opportunities WHERE id = ? AND workspace_id = ?")
    .get(input.opportunityId, input.workspaceId);
  if (!opportunity) {
    throw new DocumentError("OPPORTUNITY_NOT_FOUND", "That opportunity is not available.", 404);
  }
  const content = input.content.trim();
  if (!content || content.length > 100_000) {
    throw new DocumentError("INVALID_DOCUMENT_CONTENT", "The document content is empty or too large.");
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const tx = sqlite.transaction(() => {
    sqlite
      .prepare(
        `INSERT INTO generated_documents
          (id, workspace_id, opportunity_id, type, revision, content, status, created_at, updated_at,
           packet_id, template_version)
         VALUES (?, ?, ?, ?, 1, ?, 'draft', ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.workspaceId,
        input.opportunityId,
        input.type,
        content,
        now,
        now,
        input.packetId,
        input.templateVersion,
      );
    sqlite
      .prepare(
        `INSERT INTO document_revisions
          (id, document_id, version, content, status, created_at, workspace_id, prompt_version,
           evidence_refs_json, content_hash, review_note, reviewed_at)
         VALUES (?, ?, 1, ?, 'draft', ?, ?, ?, ?, ?, NULL, NULL)`,
      )
      .run(
        crypto.randomUUID(),
        id,
        content,
        now,
        input.workspaceId,
        input.promptVersion,
        JSON.stringify(input.evidenceRefs),
        contentHash(content),
      );
  });
  tx();
  return getDocument(sqlite, input.workspaceId, id)!;
}

export function saveDocumentRevision(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    documentId: string;
    content: string;
    expectedRevision: number;
    status?: "draft" | "reviewed";
  },
): GeneratedDocument {
  const row = documentRow(sqlite, input.workspaceId, input.documentId);
  const current = Number(row.revision);
  if (current !== input.expectedRevision) {
    throw new DocumentError(
      "DOCUMENT_CONFLICT",
      "This document changed. Your unsaved text is preserved; reload the newer revision before saving.",
      409,
    );
  }
  const content = input.content.trim();
  if (!content || content.length > 100_000) {
    throw new DocumentError("INVALID_DOCUMENT_CONTENT", "The document content is empty or too large.");
  }
  const currentRevision = getRevisionRow(sqlite, input.workspaceId, input.documentId, current);
  if (!currentRevision) throw new DocumentError("REVISION_NOT_FOUND", "The current revision is missing.", 404);
  const next = current + 1;
  const now = new Date().toISOString();
  const tx = sqlite.transaction(() => {
    sqlite
      .prepare(
        `INSERT INTO document_revisions
          (id, document_id, version, content, status, created_at, workspace_id, prompt_version,
           evidence_refs_json, content_hash, review_note, reviewed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
      )
      .run(
        crypto.randomUUID(),
        input.documentId,
        next,
        content,
        input.status ?? "draft",
        now,
        input.workspaceId,
        String(currentRevision.prompt_version ?? "manual-v1"),
        String(currentRevision.evidence_refs_json ?? "[]"),
        contentHash(content),
      );
    sqlite
      .prepare(
        `UPDATE generated_documents
         SET content = ?, revision = ?, status = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ?`,
      )
      .run(content, next, input.status ?? "draft", now, input.documentId, input.workspaceId);
  });
  tx();
  return getDocument(sqlite, input.workspaceId, input.documentId)!;
}

export function markDocumentReviewed(
  sqlite: Database.Database,
  input: { workspaceId: string; documentId: string; expectedRevision: number; note?: string },
): GeneratedDocument {
  const row = documentRow(sqlite, input.workspaceId, input.documentId);
  if (Number(row.revision) !== input.expectedRevision) {
    throw new DocumentError("DOCUMENT_CONFLICT", "This document changed before it could be marked reviewed.", 409);
  }
  const now = new Date().toISOString();
  sqlite.transaction(() => {
    sqlite
      .prepare(
        `UPDATE document_revisions SET status = 'reviewed', review_note = ?, reviewed_at = ?
         WHERE document_id = ? AND workspace_id = ? AND version = ?`,
      )
      .run(
        input.note?.slice(0, 2000) ?? null,
        now,
        input.documentId,
        input.workspaceId,
        input.expectedRevision,
      );
    sqlite
      .prepare(
        `UPDATE generated_documents SET status = 'reviewed', updated_at = ?
         WHERE id = ? AND workspace_id = ? AND revision = ?`,
      )
      .run(now, input.documentId, input.workspaceId, input.expectedRevision);
  })();
  return getDocument(sqlite, input.workspaceId, input.documentId)!;
}

export function approvalForCurrentRevision(
  sqlite: Database.Database,
  workspaceId: string,
  documentId: string,
  action: ApprovalAction,
  destination: string,
): DocumentApproval | null {
  const document = getDocument(sqlite, workspaceId, documentId);
  if (!document) return null;
  const payloadHash = revisionPayloadHash({
    documentId,
    revision: document.revision,
    content: document.currentRevision.content,
    destination,
    action,
  });
  const row = sqlite
    .prepare(
      `SELECT * FROM document_approvals
       WHERE workspace_id = ? AND document_id = ? AND revision = ? AND action = ?
         AND destination = ? AND payload_hash = ?
       ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
    .get(workspaceId, documentId, document.revision, action, destination, payloadHash) as
    | Record<string, unknown>
    | undefined;
  return row ? toApproval(row) : null;
}

export function approveDocument(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    documentId: string;
    expectedRevision: number;
    destination: string;
    action: ApprovalAction;
    approvedBy: string;
    source: string;
  },
): DocumentApproval {
  const document = getDocument(sqlite, input.workspaceId, input.documentId);
  if (!document) throw new DocumentError("DOCUMENT_NOT_FOUND", "That document is not available.", 404);
  if (document.revision !== input.expectedRevision) {
    throw new DocumentError(
      "DOCUMENT_CONFLICT",
      "The document changed. Review the exact current revision before approving it.",
      409,
    );
  }
  const destination = input.destination.trim();
  if (!destination || destination.length > 300) {
    throw new DocumentError("INVALID_DESTINATION", "Choose the exact destination before approval.");
  }
  const payloadHash = revisionPayloadHash({
    documentId: document.id,
    revision: document.revision,
    content: document.currentRevision.content,
    destination,
    action: input.action,
  });
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  sqlite.transaction(() => {
    sqlite
      .prepare(
        `INSERT INTO document_approvals
          (id, workspace_id, document_id, revision, payload_hash, destination, action,
           approved_at, approved_by, source, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.workspaceId,
        document.id,
        document.revision,
        payloadHash,
        destination,
        input.action,
        now,
        input.approvedBy,
        input.source,
        now,
      );
    sqlite
      .prepare(
        `UPDATE generated_documents SET status = 'approved', updated_at = ?
         WHERE id = ? AND workspace_id = ? AND revision = ?`,
      )
      .run(now, document.id, input.workspaceId, document.revision);
    sqlite
      .prepare(
        `UPDATE document_revisions SET status = 'approved'
         WHERE document_id = ? AND workspace_id = ? AND version = ?`,
      )
      .run(document.id, input.workspaceId, document.revision);
    sqlite
      .prepare(
        `INSERT INTO activities
          (id, workspace_id, type, text, source_attribution, created_at, opportunity_id,
           delivery_state, metadata_json, actor_source)
         VALUES (?, ?, 'document_approved', ?, ?, ?, ?, 'internal', ?, ?)`,
      )
      .run(
        crypto.randomUUID(),
        input.workspaceId,
        `Approved ${document.type} revision ${document.revision} for ${input.action} to ${destination}.`,
        input.source,
        now,
        document.opportunityId,
        JSON.stringify({ documentId: document.id, revision: document.revision, destination, action: input.action }),
        input.source,
      );
  })();
  return {
    id,
    workspaceId: input.workspaceId,
    documentId: document.id,
    revision: document.revision,
    payloadHash,
    destination,
    action: input.action,
    approvedAt: now,
    approvedBy: input.approvedBy,
    source: input.source,
  };
}

export function requireApproval(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    documentId: string;
    revision: number;
    action: ApprovalAction;
    destination: string;
  },
): { document: GeneratedDocument; approval: DocumentApproval } {
  const document = getDocument(sqlite, input.workspaceId, input.documentId);
  if (!document) throw new DocumentError("DOCUMENT_NOT_FOUND", "That document is not available.", 404);
  if (document.revision !== input.revision) {
    throw new DocumentError("DOCUMENT_CONFLICT", "A newer revision exists. Review and approve that revision first.", 409);
  }
  const approval = approvalForCurrentRevision(
    sqlite,
    input.workspaceId,
    input.documentId,
    input.action,
    input.destination,
  );
  if (!approval) {
    throw new DocumentError(
      "APPROVAL_REQUIRED",
      "The exact current payload and destination need a fresh owner approval before this action.",
      409,
    );
  }
  return { document, approval };
}

export async function exportDocument(input: {
  document: GeneratedDocument;
  format: "txt" | "docx";
}): Promise<{ bytes: Buffer | string; contentType: string; filename: string }> {
  const base = `prospect-radar-${input.document.type}-r${input.document.revision}`;
  if (input.format === "txt") {
    return {
      bytes: input.document.currentRevision.content,
      contentType: "text/plain; charset=utf-8",
      filename: `${base}.txt`,
    };
  }
  const doc = new Document({
    sections: [
      {
        children: input.document.currentRevision.content
          .split(/\r?\n/)
          .map((line) =>
            line.trim().length === 0
              ? new Paragraph("")
              : line.startsWith("#")
                ? new Paragraph({ text: line.replace(/^#+\s*/, ""), heading: HeadingLevel.HEADING_2 })
                : new Paragraph(line),
          ),
      },
    ],
  });
  return {
    bytes: await Packer.toBuffer(doc),
    contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    filename: `${base}.docx`,
  };
}

export function stableBoxFilename(input: {
  type: string;
  revision: number;
  contentHash: string;
  format?: "txt" | "docx";
}): string {
  const safeType = input.type.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 50);
  return `prospect-radar-${safeType}-r${input.revision}-${input.contentHash.slice(0, 12)}.${input.format ?? "txt"}`;
}
