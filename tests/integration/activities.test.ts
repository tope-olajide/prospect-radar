import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { recordActivity } from "@/modules/followups";

describe("activities", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(),"pr-act-")); sqlite = openDatabase(path.join(dir,"t.sqlite")).sqlite; });
  afterEach(() => { closeDatabase(sqlite); fs.rmSync(dir,{recursive:true,force:true}); });

  it("I25.1 - record activity", () => {
    recordActivity(sqlite, { workspaceId:"w", type:"discovery", text:"found role", sourceAttribution:"board" });
    const rows = sqlite.prepare("SELECT * FROM activities").all() as any[];
    expect(rows[0].text).toBe("found role");
  });
});
