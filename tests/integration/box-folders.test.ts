import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { persistConsent, createApprovedFolders } from "@/modules/box";

describe("box folders", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-boxf-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
    sqlite.prepare("INSERT OR IGNORE INTO workspaces (id,name,created_at) VALUES (?,?,?)").run("w1","W",new Date().toISOString());
    persistConsent(sqlite, { workspaceId:"w1", rootFolderId:"root", allowedFolderIds:["f1","f2"], selectedFileIds:[], autoSaveEnabled:false });
  });
  afterEach(() => { closeDatabase(sqlite); fs.rmSync(dir,{recursive:true,force:true}); });

  it("I04.3 - create approved structure", () => {
    const created = createApprovedFolders(sqlite, "w1", ["f1"]);
    expect(created).toEqual(["f1"]);
    expect(() => createApprovedFolders(sqlite, "w1", ["f9"])).toThrow();
  });
});
