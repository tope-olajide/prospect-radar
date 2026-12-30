import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import {
  approveAgentRun,
  createAgentRun,
  executeAgentRun,
  getAgentRun,
  requestAgentControl,
  setPause,
} from "@/agent/runtime";
import { seedOpportunity, seedWorkspace } from "./preparation-fixtures";

describe("agent runtime control", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-agent-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
    seedWorkspace(sqlite, "w1");
  });
  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("waits for approval, persists checkpoints, and resumes without repeating completed tools", () => {
    seedOpportunity(sqlite, { workspaceId: "w1", requirements: ["React"] });
    const created = createAgentRun(sqlite, { workspaceId: "w1", trackIds: [] });
    expect(created.status).toBe("pending_review");
    expect(executeAgentRun(sqlite, "w1", created.id).outcome).toBe("failed");
    const approved = approveAgentRun(sqlite, "w1", created.id);
    expect(approved.status).toBe("queued");
    expect(approved.jobId).toBeTruthy();
    expect(executeAgentRun(sqlite, "w1", created.id).outcome).toBe("completed");
    const finished = getAgentRun(sqlite, "w1", created.id)!;
    expect(finished.steps.filter((step) => step.status === "completed")).toHaveLength(3);
    expect(finished.plan.steps.every((step) => !("workspaceId" in step.args))).toBe(true);
  });

  it("honors pause and cancel requests between steps", () => {
    const run = createAgentRun(sqlite, { workspaceId: "w1", trackIds: [] });
    approveAgentRun(sqlite, "w1", run.id);
    const paused = requestAgentControl(sqlite, "w1", run.id, "pause");
    expect(paused.status).toBe("paused");
    expect(executeAgentRun(sqlite, "w1", run.id).outcome).toBe("paused");
    const cancelled = requestAgentControl(sqlite, "w1", run.id, "cancel");
    expect(cancelled.status).toBe("cancelled");
    expect(executeAgentRun(sqlite, "w1", run.id).outcome).toBe("cancelled");
  });

  it("caps a run at the approved step budget", () => {
    const run = createAgentRun(sqlite, { workspaceId: "w1", trackIds: [], budget: { maxSteps: 1 } });
    approveAgentRun(sqlite, "w1", run.id);
    expect(executeAgentRun(sqlite, "w1", run.id).outcome).toBe("completed");
    const finished = getAgentRun(sqlite, "w1", run.id)!;
    expect(finished.steps).toHaveLength(1);
    expect(finished.budget.maxSteps).toBe(1);
  });

  it("blocks execution while the workspace-wide agent pause is set", () => {
    const run = createAgentRun(sqlite, { workspaceId: "w1", trackIds: [] });
    approveAgentRun(sqlite, "w1", run.id);
    setPause(sqlite, "w1", true);
    expect(executeAgentRun(sqlite, "w1", run.id).outcome).toBe("paused");
    setPause(sqlite, "w1", false);
  });
});
