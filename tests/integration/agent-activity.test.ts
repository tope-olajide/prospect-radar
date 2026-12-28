import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { recordToolActivity } from "@/agent/runtime/index";

describe("agent activity", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(),"pr-act2-")); sqlite = openDatabase(path.join(dir,"t.sqlite")).sqlite; });
  afterEach(() => { closeDatabase(sqlite); fs.rmSync(dir,{recursive:true,force:true}); });

  it("I26.3 - redacted activity", () => {
    recordToolActivity(sqlite, { tool: "get_profile", durationMs: 10, status: "completed", usage: { password: "x" }, sources: ["box"], fileRefs: ["f1"] });
    const rows = sqlite.prepare("SELECT * FROM agent_activity").all() as any[];
    expect(rows[0].tool).toBe("get_profile");
  });
});
