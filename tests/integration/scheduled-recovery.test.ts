import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { createFollowup } from "@/modules/followups";
import { runBoundedDueWork } from "@/modules/settings/schedules";
import { seedOpportunity, seedWorkspace } from "./preparation-fixtures";

describe("scheduled recovery", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-scheduled-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
    seedWorkspace(sqlite, "w1");
  });
  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("records due work once, survives a database reopen, and never sends a message", () => {
    const opportunityId = seedOpportunity(sqlite, { workspaceId: "w1" });
    createFollowup(sqlite, {
      workspaceId: "w1",
      opportunityId,
      dueAt: new Date(Date.now() - 60_000).toISOString(),
      timezone: "UTC",
      reason: "Check the submitted application",
    });
    const first = runBoundedDueWork(sqlite, "w1", 20);
    expect(first.processed).toBe(1);
    const second = runBoundedDueWork(sqlite, "w1", 20);
    expect(second.processed).toBe(0);
    expect(second.skipped).toBe(1);

    const dbPath = path.join(dir, "t.sqlite");
    closeDatabase(sqlite);
    sqlite = openDatabase(dbPath).sqlite;
    const rows = sqlite
      .prepare("SELECT type, delivery_state FROM activities WHERE workspace_id = 'w1'")
      .all() as Array<{ type: string; delivery_state: string }>;
    expect(rows.some((row) => row.type === "followup_due" && row.delivery_state === "internal")).toBe(true);
    const outbox = sqlite.prepare("SELECT COUNT(*) AS count FROM notification_outbox").get() as { count: number };
    expect(outbox.count).toBe(0);
  });
});
