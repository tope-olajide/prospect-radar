import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import { persistConsent } from "@/modules/box";
import { approveDocument, createDocument } from "@/modules/documents";
import { saveDocumentToBox, type BoxRouteLike } from "@/modules/documents/box";
import {
  BoxGatewayError,
  type BoxClient,
  type BoxFolderItem,
} from "@/integrations/box";
import { seedBaseline } from "./preparation-fixtures";

describe("approved Box document export", () => {
  let sqlite: Database.Database;
  let dir: string;

  function setup() {
    const seed = seedBaseline(sqlite, { workspaceId: "w1" });
    persistConsent(sqlite, {
      workspaceId: seed.workspaceId,
      rootFolderId: "root",
      allowedFolderIds: ["folder-1"],
      selectedFileIds: [],
      autoSaveEnabled: false,
    });
    const document = createDocument(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
      packetId: null,
      type: "proposal",
      content: "A grounded proposal.",
      templateVersion: "manual-v1",
      promptVersion: "manual-v1",
      evidenceRefs: [],
    });
    return { seed, document };
  }

  function approve(seed: ReturnType<typeof setup>["seed"], document: ReturnType<typeof setup>["document"]) {
    approveDocument(sqlite, {
      workspaceId: seed.workspaceId,
      documentId: document.id,
      expectedRevision: 1,
      destination: "box:folder-1",
      action: "save_box",
      approvedBy: "owner",
      source: "test",
    });
  }

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-box-export-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("requires an exact current approval and an allowed folder", async () => {
    const { seed, document } = setup();
    await expect(
      saveDocumentToBox(sqlite, {
        workspaceId: seed.workspaceId,
        documentId: document.id,
        revision: 1,
        destinationFolderId: "folder-1",
        resolveBox: async () => ({
          state: "unavailable",
          client: null,
          message: "not called",
        }),
      }),
    ).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });
    await expect(
      saveDocumentToBox(sqlite, {
        workspaceId: seed.workspaceId,
        documentId: document.id,
        revision: 1,
        destinationFolderId: "not-allowed",
        resolveBox: async () => ({
          state: "unavailable",
          client: null,
          message: "not called",
        }),
      }),
    ).rejects.toMatchObject({ code: "BOX_RESTRICTED" });
  });

  it("saves the approved bytes under a stable filename and does not upload twice", async () => {
    const { seed, document } = setup();
    approve(seed, document);
    let uploads = 0;
    let savedName = "";
    const client = {
      async uploadFile(input: { name: string }) {
        uploads += 1;
        savedName = input.name;
        return {
          id: "box-file-1",
          name: input.name,
          versionId: "box-version-1",
          size: 20,
          mime: "text/plain",
          extension: "txt",
          sha1: "sha1",
          contentModifiedAt: null,
          parentId: "folder-1",
        };
      },
      async listFolder() {
        return [];
      },
    } as unknown as BoxClient;
    const resolveBox = async (): Promise<BoxRouteLike> => ({
      state: "connected",
      client,
      message: "",
    });
    const saved = await saveDocumentToBox(sqlite, {
      workspaceId: seed.workspaceId,
      documentId: document.id,
      revision: 1,
      destinationFolderId: "folder-1",
      resolveBox,
    });
    expect(saved.upload.status).toBe("completed");
    expect(saved.upload.boxFileId).toBe("box-file-1");
    expect(savedName).toMatch(/^prospect-radar-proposal-r1-[a-f0-9]{12}\.txt$/);
    const again = await saveDocumentToBox(sqlite, {
      workspaceId: seed.workspaceId,
      documentId: document.id,
      revision: 1,
      destinationFolderId: "folder-1",
      resolveBox,
    });
    expect(again.upload.status).toBe("completed");
    expect(uploads).toBe(1);
  });

  it("records an uncertain upload and reconciles it without duplicating the file", async () => {
    const { seed, document } = setup();
    approve(seed, document);
    let uploads = 0;
    let remoteItems: BoxFolderItem[] = [];
    const client = {
      async uploadFile() {
        uploads += 1;
        throw new BoxGatewayError("BOX_RETRYABLE", "The request timed out.", true);
      },
      async listFolder() {
        return remoteItems;
      },
    } as unknown as BoxClient;
    const resolveBox = async (): Promise<BoxRouteLike> => ({
      state: "connected",
      client,
      message: "",
    });
    await expect(
      saveDocumentToBox(sqlite, {
        workspaceId: seed.workspaceId,
        documentId: document.id,
        revision: 1,
        destinationFolderId: "folder-1",
        resolveBox,
      }),
    ).rejects.toMatchObject({ code: "BOX_UPLOAD_UNCERTAIN" });
    const stored = sqlite
      .prepare("SELECT status, filename FROM document_box_uploads WHERE document_id = ?")
      .get(document.id) as { status: string; filename: string };
    expect(stored.status).toBe("uncertain");
    remoteItems = [
      {
        type: "file",
        id: "box-file-reconciled",
        name: stored.filename,
        parentId: "folder-1",
        size: 20,
        mime: "text/plain",
        versionId: "box-version-reconciled",
      },
    ];
    const reconciled = await saveDocumentToBox(sqlite, {
      workspaceId: seed.workspaceId,
      documentId: document.id,
      revision: 1,
      destinationFolderId: "folder-1",
      reconcile: true,
      resolveBox,
    });
    expect(reconciled.upload.status).toBe("completed");
    expect(reconciled.upload.boxFileId).toBe("box-file-reconciled");
    expect(uploads).toBe(1);
  });
});
