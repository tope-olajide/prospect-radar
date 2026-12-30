import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import { DEMO_PROFILE_NAME, DEMO_WORKSPACE_NAME, seedDemoWorkspace } from "@/lib/demo-seed";

describe("demo workspace seed", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-demo-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
    sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run("demo-ws", "Owner", new Date().toISOString());
    sqlite
      .prepare(
        "INSERT INTO profiles (id, workspace_id, display_name, timezone, updated_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run("demo-ws", "demo-ws", "Owner", "UTC", new Date().toISOString());
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("labels and seeds a dedicated sample workspace", () => {
    const result = seedDemoWorkspace(sqlite, "demo-ws");
    expect(result.opportunities).toBe(3);
    expect(
      (sqlite.prepare("SELECT name FROM workspaces WHERE id = 'demo-ws'").get() as { name: string })
        .name,
    ).toBe(DEMO_WORKSPACE_NAME);
    expect(
      (
        sqlite
          .prepare("SELECT display_name FROM profiles WHERE id = 'demo-ws'")
          .get() as { display_name: string }
      ).display_name,
    ).toBe(DEMO_PROFILE_NAME);

    expect(
      (sqlite.prepare("SELECT COUNT(*) AS count FROM tracks WHERE profile_id = 'demo-ws'").get() as {
        count: number;
      }).count,
    ).toBe(3);
    const opportunities = sqlite
      .prepare(
        "SELECT description, priority, stage, score, source FROM opportunities WHERE workspace_id = ?",
      )
      .all("demo-ws") as Array<{
      description: string;
      priority: string;
      stage: string;
      score: number;
      source: string;
    }>;
    expect(opportunities).toHaveLength(3);
    expect(opportunities.every((row) => row.description.startsWith("Demo — sample data"))).toBe(true);
    expect(opportunities.every((row) => row.source === "demo")).toBe(true);
    expect(opportunities.every((row) => row.priority && row.stage === "saved")).toBe(true);

    const observations = sqlite
      .prepare("SELECT provider, excerpt FROM source_observations WHERE workspace_id = ?")
      .all("demo-ws") as Array<{ provider: string; excerpt: string }>;
    expect(observations).toHaveLength(3);
    expect(observations.every((row) => row.provider === "demo")).toBe(true);
    expect(observations.every((row) => row.excerpt.includes("not a live source result"))).toBe(true);

    expect(
      (
        sqlite
          .prepare("SELECT COUNT(*) AS count FROM box_workspaces WHERE workspace_id = ?")
          .get("demo-ws") as { count: number }
      ).count,
    ).toBe(0);
    expect(
      (
        sqlite
          .prepare("SELECT COUNT(*) AS count FROM evidence_files WHERE workspace_id = ?")
          .get("demo-ws") as { count: number }
      ).count,
    ).toBe(0);
  });

  it("is idempotent and never invents Box records", () => {
    seedDemoWorkspace(sqlite, "demo-ws");
    seedDemoWorkspace(sqlite, "demo-ws");

    expect(
      (
        sqlite
          .prepare("SELECT COUNT(*) AS count FROM opportunities WHERE workspace_id = ?")
          .get("demo-ws") as { count: number }
      ).count,
    ).toBe(3);
    expect(
      (
        sqlite
          .prepare("SELECT COUNT(*) AS count FROM source_observations WHERE workspace_id = ?")
          .get("demo-ws") as { count: number }
      ).count,
    ).toBe(3);
    expect(
      (
        sqlite
          .prepare("SELECT COUNT(*) AS count FROM opportunity_tracks WHERE workspace_id = ?")
          .get("demo-ws") as { count: number }
      ).count,
    ).toBe(3);
    expect(
      (
        sqlite
          .prepare("SELECT COUNT(*) AS count FROM box_workspaces WHERE workspace_id = ?")
          .get("demo-ws") as { count: number }
      ).count,
    ).toBe(0);
    expect(
      (
        sqlite
          .prepare("SELECT COUNT(*) AS count FROM evidence_files WHERE workspace_id = ?")
          .get("demo-ws") as { count: number }
      ).count,
    ).toBe(0);
  });
});
