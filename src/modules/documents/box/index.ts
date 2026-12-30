import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { BoxGatewayError, type BoxClient } from "@/integrations/box";
import { resolveBoxRoute } from "@/integrations/box";
import { assertFolderAllowed, getConsent, recordBoxConnectionState } from "@/modules/box";
import {
  DocumentError,
  contentHash,
  requireApproval,
  stableBoxFilename,
  type DocumentBoxUpload,
  type GeneratedDocument,
} from "@/modules/documents";

export interface BoxRouteLike {
  state: string;
  client: BoxClient | null;
  message: string;
}

export interface SaveDocumentToBoxInput {
  workspaceId: string;
  documentId: string;
  revision: number;
  destinationFolderId: string;
  reconcile?: boolean;
  resolveBox?: () => Promise<BoxRouteLike>;
}

export interface BoxSaveResult {
  document: GeneratedDocument;
  upload: DocumentBoxUpload;
  message: string;
}

function getUpload(sqlite: Database.Database, uploadId: string): DocumentBoxUpload | null {
  const row = sqlite
    .prepare("SELECT * FROM document_box_uploads WHERE id = ?")
    .get(uploadId) as Record<string, unknown> | undefined;
  if (!row) return null;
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

function updateUpload(
  sqlite: Database.Database,
  uploadId: string,
  fields: {
    status: DocumentBoxUpload["status"];
    boxFileId?: string | null;
    boxVersion?: string | null;
    errorCode?: string | null;
  },
): DocumentBoxUpload {
  sqlite
    .prepare(
      `UPDATE document_box_uploads SET status = ?, box_file_id = ?, box_version = ?, error_code = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(
      fields.status,
      fields.boxFileId ?? null,
      fields.boxVersion ?? null,
      fields.errorCode ?? null,
      new Date().toISOString(),
      uploadId,
    );
  return getUpload(sqlite, uploadId)!;
}

function recordUploadActivity(
  sqlite: Database.Database,
  workspaceId: string,
  document: GeneratedDocument,
  text: string,
): void {
  sqlite
    .prepare(
      `INSERT INTO activities
        (id, workspace_id, type, text, source_attribution, created_at, opportunity_id,
         delivery_state, metadata_json)
       VALUES (?, ?, 'document_uploaded', ?, 'box', ?, ?, 'internal', ?)`,
    )
    .run(
      crypto.randomUUID(),
      workspaceId,
      text,
      new Date().toISOString(),
      document.opportunityId,
      JSON.stringify({ documentId: document.id, revision: document.revision }),
    );
}

async function findReconciledFile(
  client: BoxClient,
  folderId: string,
  filename: string,
): Promise<{ id: string; versionId: string } | "duplicate" | null> {
  const items = await client.listFolder(folderId);
  const matches = items.filter(
    (item) => item.type === "file" && item.name === filename && item.versionId,
  );
  if (matches.length > 1) return "duplicate";
  const match = matches[0];
  return match ? { id: match.id, versionId: match.versionId! } : null;
}

export async function saveDocumentToBox(
  sqlite: Database.Database,
  input: SaveDocumentToBoxInput,
): Promise<BoxSaveResult> {
  const consent = getConsent(sqlite, input.workspaceId);
  if (!consent) {
    throw new DocumentError("BOX_CONSENT_REQUIRED", "Approve Box access before saving a document.", 403);
  }
  assertFolderAllowed(sqlite, input.workspaceId, input.destinationFolderId);
  const destination = `box:${input.destinationFolderId}`;
  const { document } = requireApproval(sqlite, {
    workspaceId: input.workspaceId,
    documentId: input.documentId,
    revision: input.revision,
    action: "save_box",
    destination,
  });
  const filename = stableBoxFilename({
    type: document.type,
    revision: document.revision,
    contentHash: document.currentRevision.contentHash,
  });
  const hash = contentHash(document.currentRevision.content);
  const now = new Date().toISOString();
  let upload = sqlite
    .prepare(
      `SELECT * FROM document_box_uploads
       WHERE document_id = ? AND revision = ? AND destination_folder_id = ? AND content_hash = ?`,
    )
    .get(document.id, document.revision, input.destinationFolderId, hash) as
    | Record<string, unknown>
    | undefined;
  let uploadId: string;
  if (upload) {
    uploadId = String(upload.id);
  } else {
    uploadId = crypto.randomUUID();
    sqlite
      .prepare(
        `INSERT INTO document_box_uploads
          (id, workspace_id, document_id, revision, destination_folder_id, filename, content_hash,
           status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'intent', ?, ?)`,
      )
      .run(
        uploadId,
        input.workspaceId,
        document.id,
        document.revision,
        input.destinationFolderId,
        filename,
        hash,
        now,
        now,
      );
    upload = sqlite.prepare("SELECT * FROM document_box_uploads WHERE id = ?").get(uploadId) as Record<string, unknown>;
  }
  const existing = getUpload(sqlite, uploadId)!;
  if (existing.status === "completed") {
    return { document, upload: existing, message: "That approved revision is already saved in Box." };
  }

  let route: BoxRouteLike;
  try {
    route = await (input.resolveBox ?? resolveBoxRoute)();
  } catch {
    throw new DocumentError("BOX_UNAVAILABLE", "The Box connector is not available right now.", 503);
  }
  if (!route.client || route.state !== "connected") {
    recordBoxConnectionState(
      sqlite,
      input.workspaceId,
      route.state === "restricted" ? "restricted" : "unavailable",
      route.state === "restricted" ? "BOX_RESTRICTED" : "BOX_UNAVAILABLE",
    );
    throw new DocumentError("BOX_UNAVAILABLE", route.message || "Box is not connected.", 503);
  }
  const client = route.client;

  if (existing.status === "uploading" || existing.status === "uncertain" || existing.status === "failed") {
    let reconciled;
    try {
      reconciled = await findReconciledFile(client, input.destinationFolderId, filename);
    } catch (error) {
      if (error instanceof BoxGatewayError && (error.code === "BOX_REAUTH" || error.code === "BOX_RESTRICTED")) {
        recordBoxConnectionState(sqlite, input.workspaceId, error.code === "BOX_REAUTH" ? "reauthorization" : "restricted", error.code);
      }
      updateUpload(sqlite, uploadId, { status: "uncertain", errorCode: "BOX_RECONCILE_FAILED" });
      throw new DocumentError(
        "BOX_RECONCILE_FAILED",
        "The earlier upload outcome could not be checked. Nothing was re-uploaded.",
        503,
      );
    }
    if (reconciled === "duplicate") {
      updateUpload(sqlite, uploadId, { status: "uncertain", errorCode: "BOX_DUPLICATE_CONFLICT" });
      throw new DocumentError(
        "BOX_DUPLICATE_CONFLICT",
        "More than one file matches this upload. Resolve the duplicate directly in Box before retrying.",
        409,
      );
    }
    if (reconciled) {
      const completed = updateUpload(sqlite, uploadId, {
        status: "completed",
        boxFileId: reconciled.id,
        boxVersion: reconciled.versionId,
        errorCode: null,
      });
      recordUploadActivity(
        sqlite,
        input.workspaceId,
        document,
        `Reconciled ${filename} in Box as file ${reconciled.id}, version ${reconciled.versionId}.`,
      );
      return {
        document,
        upload: completed,
        message: "The earlier Box upload was found and reconciled without creating a duplicate.",
      };
    }
    if (!input.reconcile) {
      updateUpload(sqlite, uploadId, { status: "uncertain", errorCode: "BOX_UPLOAD_UNCERTAIN" });
      throw new DocumentError(
        "BOX_UPLOAD_UNCERTAIN",
        "The earlier upload is not visible in the approved folder. Check Box before retrying.",
        409,
      );
    }
  }

  updateUpload(sqlite, uploadId, { status: "uploading", errorCode: null });
  try {
    const saved = await client.uploadFile({
      parentId: input.destinationFolderId,
      name: filename,
      bytes: Buffer.from(document.currentRevision.content, "utf8"),
      contentType: "text/plain; charset=utf-8",
    });
    if (!saved.id || !saved.versionId || saved.name !== filename) {
      throw new BoxGatewayError("BOX_INVALID_RESPONSE", "Box did not confirm the saved revision.");
    }
    const completed = updateUpload(sqlite, uploadId, {
      status: "completed",
      boxFileId: saved.id,
      boxVersion: saved.versionId,
      errorCode: null,
    });
    recordUploadActivity(
      sqlite,
      input.workspaceId,
      document,
      `Saved ${filename} to Box as file ${saved.id}, version ${saved.versionId}. The original evidence was not changed.`,
    );
    return { document, upload: completed, message: "Approved revision saved to the authorized Box folder." };
  } catch (error) {
    if (error instanceof BoxGatewayError && !error.retryable) {
      updateUpload(sqlite, uploadId, { status: "failed", errorCode: error.code });
      if (error.code === "BOX_REAUTH" || error.code === "BOX_RESTRICTED") {
        recordBoxConnectionState(
          sqlite,
          input.workspaceId,
          error.code === "BOX_REAUTH" ? "reauthorization" : "restricted",
          error.code,
        );
      }
      throw new DocumentError(error.code, error.message, 422);
    }
    updateUpload(sqlite, uploadId, { status: "uncertain", errorCode: "BOX_UPLOAD_UNCERTAIN" });
    try {
      const reconciled = await findReconciledFile(client, input.destinationFolderId, filename);
      if (reconciled && reconciled !== "duplicate") {
        const completed = updateUpload(sqlite, uploadId, {
          status: "completed",
          boxFileId: reconciled.id,
          boxVersion: reconciled.versionId,
          errorCode: null,
        });
        return {
          document,
          upload: completed,
          message: "The upload timed out, but the saved file was found and reconciled in Box.",
        };
      }
    } catch {
      // Preserve the uncertain intent; the next request must reconcile again.
    }
    throw new DocumentError(
      "BOX_UPLOAD_UNCERTAIN",
      "The Box upload outcome is uncertain. It was not retried. Check the approved folder before trying again.",
      503,
    );
  }
}
