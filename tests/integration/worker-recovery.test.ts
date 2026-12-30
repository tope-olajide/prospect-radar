import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { createCheckpoint, loadCheckpoint, saveCheckpoint } from "@/agent/runtime";
import { claimNextJob, completeJob, enqueueJob, renewLease } from "@/jobs/store";
import { seedWorkspace } from "./preparation-fixtures";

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
  it("does not let a second claimant own a live job", () => {
    seedWorkspace(sqlite, "w1");
    enqueueJob(sqlite, {
      workspaceId: "w1",
      kind: "test.lease",
      payload: {},
      dedupeKey: "lease-live",
    });
    const first = claimNextJob(sqlite, { workerId: "worker-a" });
    const second = claimNextJob(sqlite, { workerId: "worker-b" });
    expect(first?.id).toBeTruthy();
    expect(second).toBeNull();
    expect(sqlite.prepare("SELECT COUNT(*) AS count FROM jobs WHERE state = 'running'").get()).toEqual({
      count: 1,
    });
  });
  it("renews a fenced lease and rejects a stale owner", () => {
    seedWorkspace(sqlite, "w1");
    enqueueJob(sqlite, {
      workspaceId: "w1",
      kind: "test.lease",
      payload: {},
      dedupeKey: "lease-1",
    });
    const first = claimNextJob(sqlite, { workerId: "worker-a", leaseMs: 1 });
    expect(first?.leaseToken).toBeTruthy();
    expect(renewLease(sqlite, first!.id, first!.leaseToken!, 1)).toBe(true);
    // A second claimant can take over after the short lease expires.
    const second = claimNextJob(sqlite, {
      workerId: "worker-b",
      now: new Date(Date.now() + 10_000),
    });
    expect(second?.id).toBe(first!.id);
    expect(second?.leaseToken).not.toBe(first!.leaseToken);
    expect(completeJob(sqlite, first!.id, first!.leaseToken!)).toBe(false);
    expect(completeJob(sqlite, second!.id, second!.leaseToken!)).toBe(true);
  });
});
