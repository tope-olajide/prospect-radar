import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import { runRadarCycle, validateAutomationName } from "@/jobs/radar-cycle";

describe("radar cycle", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-cycle-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
    sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run("w1", "Workspace", new Date().toISOString());
    sqlite
      .prepare(
        "INSERT INTO profiles (id, workspace_id, display_name, timezone, updated_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run("p1", "w1", "Owner", "America/Los_Angeles", new Date().toISOString());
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

  it("queues once per automation name and local calendar date", async () => {
    const first = await runRadarCycle(sqlite, {
      workspaceId: "w1",
      automationName: "radar-daily",
      now: new Date("2026-12-30T07:30:00.000Z"),
      maxJobs: 0,
    });
    expect(first.localDate).toBe("2026-12-29");
    expect(first.queued).toHaveLength(1);
    expect(first.queued[0]?.existing).toBe(false);

    const sameDay = await runRadarCycle(sqlite, {
      workspaceId: "w1",
      automationName: "radar-daily",
      now: new Date("2026-12-30T07:45:00.000Z"),
      maxJobs: 0,
    });
    expect(sameDay.queued[0]?.existing).toBe(true);
    expect(sameDay.queued[0]?.jobId).toBe(first.queued[0]?.jobId);
    expect(
      sqlite.prepare("SELECT COUNT(*) AS count FROM jobs").get() as { count: number },
    ).toEqual({ count: 1 });

    const nextDay = await runRadarCycle(sqlite, {
      workspaceId: "w1",
      automationName: "radar-daily",
      now: new Date("2026-12-30T08:30:00.000Z"),
      maxJobs: 0,
    });
    expect(nextDay.localDate).toBe("2026-12-30");
    expect(nextDay.queued[0]?.existing).toBe(false);
    expect(nextDay.queued[0]?.jobId).not.toBe(first.queued[0]?.jobId);
    const key = sqlite
      .prepare("SELECT dedupe_key FROM jobs WHERE id = ?")
      .get(nextDay.queued[0]!.jobId) as { dedupe_key: string };
    expect(key.dedupe_key).toContain(":automation:radar-daily:2026-12-30");
  });

  it("drains only a bounded number of jobs and reports safe skip codes", async () => {
    let calls = 0;
    const result = await runRadarCycle(sqlite, {
      workspaceId: "w1",
      automationName: "radar-daily",
      now: new Date("2026-12-30T08:30:00.000Z"),
      maxJobs: 2,
      drain: async () => {
        calls += 1;
        return calls === 1 ? "completed" : "empty";
      },
    });
    expect(result.processed).toBe(1);
    expect(result.outcomes.completed).toBe(1);
    expect(result.outcomes.empty).toBe(1);

    sqlite.prepare("UPDATE tracks SET active = '0' WHERE id = 'p1:career'").run();
    const inactive = await runRadarCycle(sqlite, {
      workspaceId: "w1",
      now: new Date("2026-12-31T08:30:00.000Z"),
      maxJobs: 0,
    });
    expect(inactive.queued).toEqual([]);
  });

  it("rejects unsafe automation names", () => {
    expect(validateAutomationName("radar-daily_1")).toBe("radar-daily_1");
    expect(() => validateAutomationName("daily key")).toThrow(/automation name/);
    expect(() => validateAutomationName("")).toThrow(/automation name/);
  });
});
