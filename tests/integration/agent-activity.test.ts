import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { recordToolActivity } from "@/agent/runtime/index";
import { seedWorkspace } from "./preparation-fixtures";

describe("agent activity", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-act2-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
    seedWorkspace(sqlite, "w1");
  });
  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("stores scoped tool events with nested secrets redacted", () => {
    recordToolActivity(sqlite, {
      tool: "get_profile",
      durationMs: 10,
      status: "completed",
      usage: { password: "hunter2", tokens: 12 },
      sources: ["box"],
      fileRefs: ["f1"],
      workspaceId: "w1",
      runId: "run-1",
      stepKey: "step-1",
      artifactRefs: ["file:f1"],
    });
    const row = sqlite.prepare("SELECT * FROM agent_activity").get() as any;
    expect(row.tool).toBe("get_profile");
    expect(row.workspace_id).toBe("w1");
    expect(row.run_id).toBe("run-1");
    expect(row.step_key).toBe("step-1");
    expect(row.usage).not.toContain("hunter2");
    expect(row.usage).toContain("[redacted]");
  });
});
