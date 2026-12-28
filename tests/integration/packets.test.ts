import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { buildPacket, persistPacket } from "@/modules/preparation";

describe("packets", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(),"pr-packets-")); sqlite = openDatabase(path.join(dir,"t.sqlite")).sqlite; });
  afterEach(() => { closeDatabase(sqlite); fs.rmSync(dir,{recursive:true,force:true}); });

  it("I18.1 - rank confirmed claims", () => {
    const p = buildPacket("opp1", ["react","node"], ["react"]);
    expect(p.gaps).toEqual(["node"]);
  });
  it("I18.2 - persist edits", () => {
    const id = persistPacket(sqlite, buildPacket("opp1", ["react"], []));
    expect(id).toBeTruthy();
  });
});
