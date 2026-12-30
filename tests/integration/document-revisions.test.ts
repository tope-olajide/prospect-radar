import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import {
  approveDocument,
  createDocument,
  exportDocument,
  listRevisions,
  requireApproval,
  saveDocumentRevision,
} from "@/modules/documents";
import { seedBaseline } from "./preparation-fixtures";

describe("document revisions, approvals, and exports", () => {
  let sqlite: Database.Database;
  let dir: string;
  const baseline = () => seedBaseline(sqlite, { workspaceId: "w1" });

  function createDraft() {
    const seed = baseline();
    return {
      seed,
      document: createDocument(sqlite, {
        workspaceId: seed.workspaceId,
        opportunityId: seed.opportunityId,
        packetId: null,
        type: "resume",
        content: "First draft",
        templateVersion: "manual-v1",
        promptVersion: "manual-v1",
        evidenceRefs: [],
      }),
    };
  }

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-docrev-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("keeps every revision immutable and rejects stale writes", () => {
    const { seed, document } = createDraft();
    const second = saveDocumentRevision(sqlite, {
      workspaceId: seed.workspaceId,
      documentId: document.id,
      expectedRevision: 1,
      content: "Second draft",
    });
    expect(second.revision).toBe(2);
    expect(second.currentRevision.content).toBe("Second draft");
    const revisions = listRevisions(sqlite, seed.workspaceId, document.id);
    expect(revisions.map((revision) => revision.content)).toEqual(["First draft", "Second draft"]);
    expect(() =>
      saveDocumentRevision(sqlite, {
        workspaceId: seed.workspaceId,
        documentId: document.id,
        expectedRevision: 1,
        content: "Stale overwrite",
      }),
    ).toThrowError(expect.objectContaining({ code: "DOCUMENT_CONFLICT" }));
  });

  it("binds approval to the exact revision, content, action, and destination", () => {
    const { seed, document } = createDraft();
    approveDocument(sqlite, {
      workspaceId: seed.workspaceId,
      documentId: document.id,
      expectedRevision: 1,
      destination: "export:txt",
      action: "export",
      approvedBy: "owner",
      source: "test",
    });
    expect(
      requireApproval(sqlite, {
        workspaceId: seed.workspaceId,
        documentId: document.id,
        revision: 1,
        action: "export",
        destination: "export:txt",
      }).approval.revision,
    ).toBe(1);
    expect(() =>
      requireApproval(sqlite, {
        workspaceId: seed.workspaceId,
        documentId: document.id,
        revision: 1,
        action: "export",
        destination: "export:docx",
      }),
    ).toThrowError(expect.objectContaining({ code: "APPROVAL_REQUIRED" }));

    saveDocumentRevision(sqlite, {
      workspaceId: seed.workspaceId,
      documentId: document.id,
      expectedRevision: 1,
      content: "Changed after approval",
    });
    expect(() =>
      requireApproval(sqlite, {
        workspaceId: seed.workspaceId,
        documentId: document.id,
        revision: 2,
        action: "export",
        destination: "export:txt",
      }),
    ).toThrowError(expect.objectContaining({ code: "APPROVAL_REQUIRED" }));
  });

  it("exports the approved content truthfully as text or a real docx", async () => {
    const { seed, document } = createDraft();
    const txt = await exportDocument({ document, format: "txt" });
    expect(txt.filename).toBe("prospect-radar-resume-r1.txt");
    expect(txt.bytes).toBe("First draft");
    const docx = await exportDocument({ document, format: "docx" });
    expect(docx.contentType).toContain("wordprocessingml.document");
    expect(Buffer.isBuffer(docx.bytes)).toBe(true);
    expect((docx.bytes as Buffer).subarray(0, 2).toString()).toBe("PK");
    const activities = sqlite
      .prepare("SELECT text FROM activities WHERE workspace_id = ?")
      .all(seed.workspaceId) as Array<{ text: string }>;
    expect(activities.some((activity) => /submitted|sent/i.test(activity.text))).toBe(false);
  });
});
