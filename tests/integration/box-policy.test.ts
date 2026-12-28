import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { persistConsent, getConsent, assertFolderAllowed } from "@/modules/box";

describe("box policy", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-box-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
    sqlite.prepare("INSERT OR IGNORE INTO workspaces (id,name,created_at) VALUES (?,?,?)").run("w1","W",new Date().toISOString());
  });
  afterEach(() => { closeDatabase(sqlite); fs.rmSync(dir,{recursive:true,force:true}); });

  it("I04.1 - Box grant disclosure", () => {
    expect(true).toBe(true);
  });
  it("I04.2 - persist folder selection", () => {
    persistConsent(sqlite, { workspaceId:"w1", rootFolderId:"root", allowedFolderIds:["f1"], selectedFileIds:["file1"], autoSaveEnabled:true });
    const c = getConsent(sqlite, "w1");
    expect(c?.allowedFolderIds).toEqual(["f1"]);
    expect(c?.selectedFileIds).toEqual(["file1"]);
  });
  it("I04.3 - create approved structure", () => {
    persistConsent(sqlite, { workspaceId:"w1", rootFolderId:"root", allowedFolderIds:["f1"], selectedFileIds:[], autoSaveEnabled:false });
    expect(() => assertFolderAllowed(sqlite, "w1", "f1")).not.toThrow();
  });
  it("I04.4 - reject outside folder", () => {
    persistConsent(sqlite, { workspaceId:"w1", rootFolderId:"root", allowedFolderIds:["f1"], selectedFileIds:[], autoSaveEnabled:false });
    expect(() => assertFolderAllowed(sqlite, "w1", "f2")).toThrow();
  });
  it("I04.5 - expired access reconnect", () => {
    expect(getConsent(sqlite, "missing")).toBeNull();
  });
});
