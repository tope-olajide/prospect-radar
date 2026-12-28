import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { upsertFollowup, listDueFollowups } from "@/modules/followups";

describe("followups", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(),"pr-follow-")); sqlite = openDatabase(path.join(dir,"t.sqlite")).sqlite; });
  afterEach(() => { closeDatabase(sqlite); fs.rmSync(dir,{recursive:true,force:true}); });

  it("I25.2 - store due times", () => {
    upsertFollowup(sqlite, { workspaceId:"w", contact:"boss", dueAt:"2026-12-30T10:00:00Z" });
    expect(listDueFollowups(sqlite, "w", "2026-12-28T00:00:00Z")).toHaveLength(0);
  });
  it("I25.4 - suppress do-not-contact", () => {
    upsertFollowup(sqlite, { workspaceId:"w", contact:"x", dueAt:"2026-12-28T00:00:00Z", doNotContact: true });
    expect(listDueFollowups(sqlite, "w", "2026-12-29T00:00:00Z")).toHaveLength(0);
  });
});
