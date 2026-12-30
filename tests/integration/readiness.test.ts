import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { closeDatabase, openDatabase } from "@/db/client";
import { getRuntimeReadiness, READINESS_CONNECTORS } from "@/modules/runtime/readiness";
import type { ConnectorHealth } from "@/integrations/connector-health";

function tempPaths() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pr-readiness-"));
  return { root, dataDir: path.join(root, "data") };
}

describe("runtime readiness", () => {
  it("reports a ready Sprite with required connectors and the last automation result", async () => {
    const { root, dataDir } = tempPaths();
    const { sqlite } = openDatabase(path.join(dataDir, "prospect-radar.sqlite"));
    const workspaceId = "ws_ready";
    const now = new Date("2026-12-30T12:00:00.000Z");
    sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run(workspaceId, "Ready", now.toISOString());
    sqlite
      .prepare(
        `INSERT INTO jobs (id, workspace_id, kind, payload_json, dedupe_key, state, available_at, updated_at, created_at)
         VALUES (?, ?, 'career.scan', '{}', ?, 'completed', ?, ?, ?)`,
      )
      .run(
        "job_automation",
        workspaceId,
        "scan:ws_ready:track:automation:weekday-cron:2026-12-30",
        now.toISOString(),
        now.toISOString(),
        now.toISOString(),
      );
    sqlite
      .prepare("INSERT INTO runs (id, workspace_id, kind, status, created_at, updated_at) VALUES (?, ?, 'career.scan', 'completed', ?, ?)")
      .run("run_automation", workspaceId, now.toISOString(), now.toISOString());
    sqlite.prepare("INSERT INTO run_jobs (run_id, job_id) VALUES (?, ?)").run("run_automation", "job_automation");

    const health = READINESS_CONNECTORS.map(
      (name): ConnectorHealth => ({ name, state: "connected" }),
    );
    const readiness = await getRuntimeReadiness(sqlite, workspaceId, {
      env: {
        NODE_ENV: "test",
        PROSPECT_RADAR_RUNTIME_KIND: "sprite",
        PROSPECT_RADAR_RUNTIME_NAME: "prospect-radar",
        PROSPECT_RADAR_DURABLE_ROOT: root,
        PROSPECT_RADAR_DATA_DIR: dataDir,
      },
      now,
      discoverConnectors: async () => health,
    });

    expect(readiness.runtime).toEqual({
      kind: "sprite",
      name: "prospect-radar",
      source: "environment",
    });
    expect(readiness.storage).toMatchObject({
      state: "ready",
      durableRootConfigured: true,
      writable: true,
      integrity: "unchecked",
    });
    expect(readiness.worker.state).toBe("active");
    expect(readiness.connectors).toHaveLength(4);
    expect(readiness.connectors.every((connector) => connector.state === "connected")).toBe(true);
    expect(readiness.lastScheduledDiscovery).toEqual({
      id: "run_automation",
      status: "completed",
      finishedAt: now.toISOString(),
      jobId: "job_automation",
    });
    expect(JSON.stringify(readiness)).not.toContain(dataDir);
    closeDatabase(sqlite);
  });

  it("keeps connector failures and setup states honest without returning raw errors", async () => {
    const { root, dataDir } = tempPaths();
    const { sqlite } = openDatabase(path.join(dataDir, "prospect-radar.sqlite"));
    const workspaceId = "ws_states";
    sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run(workspaceId, "States", "2026-12-30T00:00:00.000Z");
    const states: Record<string, ConnectorHealth["state"]> = {
      box: "restricted",
      tavily: "reauthorization",
      gemini: "unavailable",
      github: "setup",
    };
    const readiness = await getRuntimeReadiness(sqlite, workspaceId, {
      env: {
        NODE_ENV: "test",
        PROSPECT_RADAR_DURABLE_ROOT: root,
        PROSPECT_RADAR_DATA_DIR: dataDir,
      },
      discoverConnectors: async () => [
        { name: "box", state: "restricted", reason: "provider said secret-value" },
        { name: "tavily", state: "reauthorization" },
        { name: "gemini", state: "unavailable" },
        { name: "github", state: "setup" },
      ],
    });
    expect(Object.fromEntries(readiness.connectors.map((connector) => [connector.name, connector.state])))
      .toEqual(states);
    expect(JSON.stringify(readiness)).not.toContain("secret-value");
    expect(JSON.stringify(readiness)).not.toContain("provider said");
    closeDatabase(sqlite);
  });

  it("reports unknown runtime, unavailable storage, disabled worker, and setup for missing connectors", async () => {
    const { root } = tempPaths();
    const { sqlite } = openDatabase(path.join(root, "prospect-radar.sqlite"));
    const workspaceId = "ws_unknown";
    sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run(workspaceId, "Unknown", "2026-12-30T00:00:00.000Z");
    const readiness = await getRuntimeReadiness(sqlite, workspaceId, {
      env: {
        NODE_ENV: "test",
        PROSPECT_RADAR_DURABLE_ROOT: "/home/sprite",
        PROSPECT_RADAR_DATA_DIR: "/data/prospect-radar",
        PR_DISABLE_EMBEDDED_WORKER: "1",
      },
      discoverConnectors: async () => {
        throw new Error("raw provider error");
      },
    });
    expect(readiness.runtime.kind).toBe("unknown");
    expect(readiness.storage).toMatchObject({
      state: "unavailable",
      durableRootConfigured: false,
      writable: false,
    });
    expect(readiness.worker.embedded).toBe(false);
    expect(readiness.worker.state).toBe("disabled");
    expect(readiness.connectors.every((connector) => connector.state === "setup")).toBe(true);
    closeDatabase(sqlite);
  });
});
