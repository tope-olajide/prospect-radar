import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import { getRun } from "@/jobs/store";
import { processNextJob, JobStore, claimExpiredLeases } from "@/jobs/worker";
import {
  getScanSteps,
  processCareerScanJob,
  queueCareerScan,
  ScanSetupError,
  lastCareerScan,
} from "@/modules/discovery/scan";
import { claimNextJob } from "@/jobs/store";
import { getOpportunity, listOpportunities } from "@/modules/opportunities";

describe("scan worker", () => {
  let sqlite: Database.Database;
  let dir: string;
  let dbPath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-scan-"));
    dbPath = path.join(dir, "test.sqlite");
    sqlite = openDatabase(dbPath).sqlite;
    sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run("w1", "Workspace", new Date().toISOString());
    sqlite
      .prepare("INSERT INTO profiles (id, workspace_id, display_name, timezone, updated_at) VALUES (?, ?, ?, 'UTC', ?)")
      .run("p1", "w1", "Owner", new Date().toISOString());
    sqlite
      .prepare(
        `INSERT INTO tracks (id, profile_id, type, active, preferences_json, scoring_weights_json, search_strategy_json, updated_at)
         VALUES ('p1:career', 'p1', 'career', '1', ?, '{}', '{}', ?)`,
      )
      .run(
        JSON.stringify({
          roles: ["Platform Engineer"],
          locations: ["Remote"],
          skills: ["TypeScript"],
          sources: ["publicboards"],
          boards: [{ board: "greenhouse", token: "example" }],
        }),
        new Date().toISOString(),
      );
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function boardResult(id: string, title = "Platform Engineer") {
    return {
      id: `greenhouse:example:${id}`,
      title,
      url: `https://jobs.example/${id}`,
      source: "publicboards",
      provider: "publicboards" as const,
      board: "greenhouse" as const,
      boardToken: "example",
      organization: "Example",
      location: "Remote",
      excerpt: "Build safe platforms.",
      description: "Build safe platforms with TypeScript.",
      publishedAt: "2026-01-01T00:00:00.000Z",
      observedAt: "2026-01-02T00:00:00.000Z",
      externalId: id,
      applicationUrl: `https://jobs.example/${id}`,
    };
  }

  it("queues and executes a source-backed scan through the durable worker", async () => {
    const queued = queueCareerScan(sqlite, "w1");
    expect(queued.summary.status).toBe("queued");
    const outcome = await processNextJob(sqlite, {
      workerId: "test-worker",
      scanDependencies: {
        fetchBoard: async () => [boardResult("1"), boardResult("2", "Data Engineer")],
      },
    });
    expect(outcome).toBe("completed");
    const run = getRun(sqlite, "w1", queued.runId)!;
    expect(run.status).toBe("completed");
    expect(run.completed).toBe(1);
    const steps = getScanSteps(sqlite, "w1", queued.runId);
    expect(steps.some((step) => step.key === "summary" && step.status === "completed")).toBe(true);
    const listed = listOpportunities(sqlite, "w1");
    expect(listed.total).toBe(2);
    const opportunity = listed.items.find((item) => item.title === "Platform Engineer");
    expect(opportunity).toBeTruthy();
    const detail = getOpportunity(sqlite, "w1", opportunity!.id)!;
    expect(detail.observations[0]).toMatchObject({
      provider: "publicboards",
      verificationStatus: "verified",
    });
    expect(detail.priority).toBeTruthy();
    expect(detail.score).toBeTruthy();
  });

  it("keeps the queued run after reopening the database", async () => {
    const queued = queueCareerScan(sqlite, "w1");
    closeDatabase(sqlite);
    sqlite = openDatabase(dbPath).sqlite;
    const reopened = getRun(sqlite, "w1", queued.runId);
    expect(reopened?.status).toBe("queued");
    expect(lastCareerScan(sqlite, "w1")?.id).toBe(queued.runId);
  });

  it("does not fabricate results when no provider or source is ready", () => {
    sqlite
      .prepare("UPDATE tracks SET preferences_json = ? WHERE id = 'p1:career'")
      .run(JSON.stringify({ roles: ["Platform Engineer"], sources: ["exa"] }));
    expect(() => queueCareerScan(sqlite, "w1")).toThrow(ScanSetupError);
  });

  it("requires confirmed search terms rather than a placeholder default", () => {
    sqlite
      .prepare("UPDATE tracks SET preferences_json = ? WHERE id = 'p1:career'")
      .run(JSON.stringify({ source: ["publicboards"] }));
    expect(() => queueCareerScan(sqlite, "w1")).toThrow(/Confirm a role/);
  });

  it("does not repeat completed checkpoint effects when the same job is processed again", async () => {
    queueCareerScan(sqlite, "w1");
    const job = claimNextJob(sqlite, { workerId: "test-worker" })!;
    let calls = 0;
    const dependencies = {
      fetchBoard: async () => {
        calls += 1;
        return [boardResult("1")];
      },
    };
    const first = await processCareerScanJob(sqlite, job, dependencies);
    const second = await processCareerScanJob(sqlite, job, dependencies);
    expect(calls).toBe(1);
    expect(first.opportunities).toEqual(second.opportunities);
    expect(listOpportunities(sqlite, "w1").total).toBe(1);
  });

  it("completes honestly when a source returns no matches", async () => {
    const queued = queueCareerScan(sqlite, "w1");
    expect(
      await processNextJob(sqlite, {
        workerId: "test-worker",
        scanDependencies: { fetchBoard: async () => [] },
      }),
    ).toBe("completed");
    expect(getRun(sqlite, "w1", queued.runId)?.status).toBe("completed");
    expect(listOpportunities(sqlite, "w1").total).toBe(0);
  });

  it("deduplicates an idempotent queue request and hides other workspace runs", () => {
    const first = queueCareerScan(sqlite, "w1", { idempotencyKey: "same-request" });
    const second = queueCareerScan(sqlite, "w1", { idempotencyKey: "same-request" });
    expect(second.existing).toBe(true);
    expect(second.runId).toBe(first.runId);
    sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run("w2", "Other", new Date().toISOString());
    expect(getRun(sqlite, "w2", first.runId)).toBeNull();
  });

  it("keeps legacy lease helpers for compatibility", () => {
    const store = new JobStore(new Map());
    store.enqueue({ id: "j1", type: "scan", workspaceId: "w" });
    expect(store.claim()?.status).toBe("running");
    expect(claimExpiredLeases(store.list(), Date.now())).toEqual([]);
  });
});
