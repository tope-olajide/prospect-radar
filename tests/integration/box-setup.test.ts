import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import { upsertEvidenceFile } from "@/modules/evidence";
import {
  getConsent,
  persistConsent,
  recordBoxConnectionState,
  updateOcrConsent,
  updateSelectedFileIds,
} from "@/modules/box";

describe("Box setup state", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-box-setup-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
    sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run("w1", "Workspace", new Date().toISOString());
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("stores the approved scope, explicit selection, and OCR consent", () => {
    persistConsent(sqlite, {
      workspaceId: "w1",
      rootFolderId: "root",
      allowedFolderIds: ["evidence-folder", "drafts-folder"],
      selectedFileIds: ["file1"],
      autoSaveEnabled: true,
      ocrConsent: true,
    });
    const consent = getConsent(sqlite, "w1");
    expect(consent).toMatchObject({
      rootFolderId: "root",
      selectedFileIds: ["file1"],
      autoSaveEnabled: true,
      ocrConsent: true,
      connectionState: "connected",
    });
    expect(consent?.allowedFolderIds).toEqual([
      "root",
      "evidence-folder",
      "drafts-folder",
    ]);
  });

  it("updates selection and connection state with revision", () => {
    persistConsent(sqlite, {
      workspaceId: "w1",
      rootFolderId: "root",
      allowedFolderIds: ["root"],
      selectedFileIds: ["file1"],
      autoSaveEnabled: false,
    });
    expect(updateSelectedFileIds(sqlite, "w1", ["file2"])?.selectedFileIds).toEqual(["file2"]);
    expect(updateOcrConsent(sqlite, "w1", true)?.ocrConsent).toBe(true);
    recordBoxConnectionState(sqlite, "w1", "reauthorization", "BOX_REAUTH");
    expect(getConsent(sqlite, "w1")).toMatchObject({
      connectionState: "reauthorization",
      lastErrorCode: "BOX_REAUTH",
    });
    recordBoxConnectionState(sqlite, "w1", "connected", null);
    expect(getConsent(sqlite, "w1")).toMatchObject({
      connectionState: "connected",
      lastErrorCode: null,
    });
  });

  it("keeps versioned evidence rows distinct", () => {
    const fileId = upsertEvidenceFile(sqlite, {
      workspaceId: "w1",
      boxFileId: "file1",
      boxVersion: "v1",
      folderId: "root",
      name: "brief.txt",
      mime: "text/plain",
      size: 5,
    });
    expect(fileId).toBeTruthy();
    const second = upsertEvidenceFile(sqlite, {
      workspaceId: "w1",
      boxFileId: "file1",
      boxVersion: "v2",
      folderId: "root",
      name: "brief.txt",
      mime: "text/plain",
      size: 5,
    });
    expect(second).not.toBe(fileId);
  });
});
