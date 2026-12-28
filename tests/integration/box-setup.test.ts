import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { persistConsent, getConsent } from "@/modules/box";
import { upsertEvidenceFile } from "@/modules/evidence";

describe("box setup", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-boxsetup-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
    sqlite.prepare("INSERT OR IGNORE INTO workspaces (id,name,created_at) VALUES (?,?,?)").run("w1","W",new Date().toISOString());
  });
  afterEach(() => { closeDatabase(sqlite); fs.rmSync(dir,{recursive:true,force:true}); });

  it("box setup integration", () => {
    persistConsent(sqlite, { workspaceId:"w1", rootFolderId:"root", allowedFolderIds:["f1"], selectedFileIds:["file1"], autoSaveEnabled:true });
    const c = getConsent(sqlite, "w1");
    expect(c?.selectedFileIds).toEqual(["file1"]);
    const fileId = upsertEvidenceFile(sqlite, { workspaceId:"w1", boxFileId:"file1", boxVersion:"v1", folderId:"f1", name:"doc.txt", mime:"text/plain", size:5 });
    expect(fileId).toBeTruthy();
  });
});
