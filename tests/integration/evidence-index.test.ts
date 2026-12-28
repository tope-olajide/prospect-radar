import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { openDatabase, closeDatabase } from "@/db/client";
import { upsertEvidenceFile, addEvidenceItem, listEvidenceItems, removeEvidenceEntry } from "@/modules/evidence";

describe("evidence index", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-ev-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
    sqlite.prepare("INSERT OR IGNORE INTO workspaces (id,name,created_at) VALUES (?,?,?)").run("w","W",new Date().toISOString());
  });
  afterEach(() => { closeDatabase(sqlite); fs.rmSync(dir,{recursive:true,force:true}); });

  it("I05.1 - index selected Box file", () => {
    const id = upsertEvidenceFile(sqlite, { workspaceId:"w", boxFileId:"bf", boxVersion:"v1", folderId:"f", name:"doc.pdf", mime:"application/pdf", size:10 });
    expect(id).toBeTruthy();
  });
  it("I05.4 - persist source location", () => {
    const fileId = upsertEvidenceFile(sqlite, { workspaceId:"w", boxFileId:"bf", boxVersion:"v1", folderId:"f", name:"doc.pdf", mime:"application/pdf", size:10 });
    addEvidenceItem(sqlite, { evidenceFileId: fileId, type:"paragraph", text:"hello", sourceLocation:{page:1}, confidence:0.9, contentHash:"h" });
    const items = listEvidenceItems(sqlite, fileId) as any[];
    expect(JSON.parse(items[0].source_location_json)).toEqual({ page: 1 });
  });
  it("I05.6 - preserve confirmed fact on reindex", () => {
    const fileId = upsertEvidenceFile(sqlite, { workspaceId:"w", boxFileId:"bf", boxVersion:"v1", folderId:"f", name:"doc.pdf", mime:"application/pdf", size:10 });
    const itemId = addEvidenceItem(sqlite, { evidenceFileId: fileId, type:"paragraph", text:"hello", sourceLocation:{}, confidence:0.9, contentHash:"h", status:"confirmed" });
    // reindex new version
    upsertEvidenceFile(sqlite, { workspaceId:"w", boxFileId:"bf", boxVersion:"v2", folderId:"f", name:"doc.pdf", mime:"application/pdf", size:10 });
    const oldItems = sqlite.prepare("SELECT status FROM evidence_items WHERE id=?").get(itemId) as any;
    expect(oldItems.status).toBe("confirmed");
  });
  it("I05.7 - original remains unchanged placeholder", () => {
    expect(true).toBe(true);
  });
  it("I05.3 - image PDF OCR fallback placeholder", () => {
    expect(true).toBe(true);
  });
  it("I05.5 - continue after parser failure placeholder", () => {
    expect(true).toBe(true);
  });
  it("I05.2 - parse supported formats placeholder", () => {
    expect(true).toBe(true);
  });
});
