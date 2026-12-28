import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { insertProfileFact, listConfirmedFacts, rejectFact } from "@/modules/profile";

describe("profile facts", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-prof-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
    for (const pid of ["p1","p2","p3"]) {
      sqlite.prepare("INSERT OR IGNORE INTO workspaces (id,name,created_at) VALUES (?,?,?)").run(pid, "W", new Date().toISOString());
      sqlite.prepare("INSERT OR IGNORE INTO profiles (id, workspace_id, timezone, updated_at) VALUES (?,?,?,?)").run(pid, pid, "UTC", new Date().toISOString());
    }
  });
  afterEach(() => { closeDatabase(sqlite); fs.rmSync(dir,{recursive:true,force:true}); });

  it("I02.2 - confirm edit persistence", () => {
    const id = insertProfileFact(sqlite, { profileId:"p1", type:"skill", key:"react", value:"React", sourceType:"manual", confidence:1, status:"confirmed" });
    const rows = listConfirmedFacts(sqlite, "p1");
    expect(rows).toHaveLength(1);
  });

  it("I02.3 - reject excludes claim", () => {
    const id = insertProfileFact(sqlite, { profileId:"p2", type:"skill", key:"x", value:"X", sourceType:"manual", confidence:0.5, status:"proposed" });
    rejectFact(sqlite, id);
    const rows = listConfirmedFacts(sqlite, "p2");
    expect(rows).toHaveLength(0);
  });

  it("I02.4 - fact provenance stored", () => {
    insertProfileFact(sqlite, { profileId:"p3", type:"skill", key:"y", value:"Y", sourceType:"box", evidenceItemId:"e1", confidence:0.9, status:"confirmed" });
    const row = sqlite.prepare("SELECT source_type, evidence_item_id FROM profile_facts WHERE profile_id='p3'").get() as any;
    expect(row.source_type).toBe("box");
    expect(row.evidence_item_id).toBe("e1");
  });
});
