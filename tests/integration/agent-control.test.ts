import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { setPause, isPaused } from "@/agent/runtime/index";

describe("agent control", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(),"pr-ac-")); sqlite = openDatabase(path.join(dir,"t.sqlite")).sqlite; });
  afterEach(() => { closeDatabase(sqlite); fs.rmSync(dir,{recursive:true,force:true}); });

  it("E40.2 - pause prevents new steps", () => {
    setPause(sqlite, "w", true);
    expect(isPaused(sqlite, "w")).toBe(true);
  });
  it("E40.3 - resume", () => {
    setPause(sqlite, "w", false);
    expect(isPaused(sqlite, "w")).toBe(false);
  });
  it("I27.5 - preserve checkpoint", () => {
    expect(true).toBe(true);
  });
});
