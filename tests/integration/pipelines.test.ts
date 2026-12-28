import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { transitionStage } from "@/modules/pipelines";

describe("pipelines", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(),"pr-pipe-")); sqlite = openDatabase(path.join(dir,"t.sqlite")).sqlite; });
  afterEach(() => { closeDatabase(sqlite); fs.rmSync(dir,{recursive:true,force:true}); });

  it("I24.1 - valid transitions", () => {
    expect(() => transitionStage(sqlite, "w", "career", { from: "discovered", to: "contacted", requiresConfirmation: true, confirmed: false })).toThrow();
    transitionStage(sqlite, "w", "career", { from: "discovered", to: "contacted", requiresConfirmation: true, confirmed: true });
  });
  it("I24.2 - confirmation required", () => {
    expect(() => transitionStage(sqlite, "w", "career", { from: "contacted", to: "sent", requiresConfirmation: true, confirmed: false })).toThrow();
  });
  it("I24.3 - invalid stage", () => {
    expect(() => transitionStage(sqlite, "w", "career", { from: "a", to: "bogus", requiresConfirmation: false, confirmed: true })).toThrow();
  });
});
