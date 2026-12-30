import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import {
  clearConsent,
  getConsent,
  persistConsent,
  updateAutoSave,
} from "@/modules/box";
import { upsertEvidenceFile } from "@/modules/evidence";

describe("Box preferences and consent", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-box-prefs-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
    sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run("w1", "Workspace", new Date().toISOString());
    persistConsent(sqlite, {
      workspaceId: "w1",
      rootFolderId: "root",
      allowedFolderIds: ["root"],
      selectedFileIds: ["file1"],
      autoSaveEnabled: false,
    });
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("persists the automatic-saving preference without uploading or changing originals", () => {
    expect(getConsent(sqlite, "w1")?.autoSaveEnabled).toBe(false);
    expect(updateAutoSave(sqlite, "w1", true)?.autoSaveEnabled).toBe(true);
    expect(
      (
        sqlite
          .prepare("SELECT COUNT(*) AS count FROM evidence_files WHERE workspace_id = ?")
          .get("w1") as { count: number }
      ).count,
    ).toBe(0);
  });

  it("removing consent clears local authorization but keeps indexed evidence", () => {
    const fileId = upsertEvidenceFile(sqlite, {
      workspaceId: "w1",
      boxFileId: "file1",
      boxVersion: "v1",
      folderId: "root",
      name: "brief.txt",
      mime: "text/plain",
      size: 5,
    });
    clearConsent(sqlite, "w1");
    expect(getConsent(sqlite, "w1")).toBeNull();
    expect(
      (
        sqlite
          .prepare("SELECT COUNT(*) AS count FROM evidence_files WHERE id = ?")
          .get(fileId) as { count: number }
      ).count,
    ).toBe(1);
  });
});
