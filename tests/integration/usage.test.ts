import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { recordUsage, getUsage, checkLimit } from "@/integrations/usage";

describe("usage", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(),"pr-usage-")); sqlite = openDatabase(path.join(dir,"t.sqlite")).sqlite; });
  afterEach(() => { closeDatabase(sqlite); fs.rmSync(dir,{recursive:true,force:true}); });

  it("usage ledger", () => {
    recordUsage(sqlite, { provider:"exa", units:5, estimated:false });
    expect(getUsage(sqlite,"exa")).toBe(5);
    expect(checkLimit(sqlite,"exa",10)).toBe(true);
    expect(checkLimit(sqlite,"exa",5)).toBe(false);
  });
});
