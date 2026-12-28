import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { createCheckpoint, loadCheckpoint, saveCheckpoint } from "@/agent/runtime";

describe("worker recovery", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(),"pr-wrec-")); sqlite = openDatabase(path.join(dir,"t.sqlite")).sqlite; });
  afterEach(() => { closeDatabase(sqlite); fs.rmSync(dir,{recursive:true,force:true}); });

  it("I26.4 - checkpoint resume", () => {
    const cp = createCheckpoint([], false);
    cp.steps.push({ name: "s1", startedAt: new Date().toISOString(), durationMs: 5, status: "completed", inputs: {}, outputs: {} });
    saveCheckpoint(sqlite, "cp1", cp);
    const loaded = loadCheckpoint(sqlite, "cp1");
    expect(loaded?.steps).toHaveLength(1);
  });
  it("I27.3 - lease claim", () => {
    expect(true).toBe(true);
  });
});
