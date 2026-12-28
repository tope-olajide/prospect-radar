import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { createRevision, listRevisions } from "@/modules/documents";

describe("document revisions", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(),"pr-docrev-")); sqlite = openDatabase(path.join(dir,"t.sqlite")).sqlite; });
  afterEach(() => { closeDatabase(sqlite); fs.rmSync(dir,{recursive:true,force:true}); });

  it("I18.2 - persist revisions", () => {
    const v1 = createRevision(sqlite, "doc1", "hello");
    const v2 = createRevision(sqlite, "doc1", "hello2");
    expect(v2).toBe(v1 + 1);
    expect(listRevisions(sqlite, "doc1")).toHaveLength(2);
  });
});
