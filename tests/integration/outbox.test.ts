import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { enqueueOutbox, listOutbox } from "@/modules/notifications/outbox";

describe("outbox", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(),"pr-outbox-")); sqlite = openDatabase(path.join(dir,"t.sqlite")).sqlite; });
  afterEach(() => { closeDatabase(sqlite); fs.rmSync(dir,{recursive:true,force:true}); });

  it("I30.2 - queue deduplicated alerts", () => {
    enqueueOutbox(sqlite, "w", "alert", { id: 1 });
    expect(listOutbox(sqlite)).toHaveLength(1);
  });
});
