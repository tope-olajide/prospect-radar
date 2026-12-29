import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  validateFlyRuntime,
  getFlyEntryPoints,
  getFlyRuntimeHealth,
} from "@/integrations/fly/runtime";
import { getWorkerEntryPoint } from "@/jobs/worker";
import { openDatabase, closeDatabase } from "@/db/client";
import { isDurablePath } from "@/lib/config";

describe("fly runtime", () => {
  it("I36.1 - durable Sprite configuration requires a durable data directory", () => {
    expect(() =>
      validateFlyRuntime({ httpPort: 3000, durableDataDir: "/tmp/data" }),
    ).toThrow();
  });

  it("I36.2 - registered HTTP service requires a positive port", () => {
    expect(() =>
      validateFlyRuntime({ httpPort: 0, durableDataDir: "/data/prospect-radar" }),
    ).toThrow();
  });

  it("I36.5 - public service requires authentication", () => {
    expect(() =>
      validateFlyRuntime({
        httpPort: 3000,
        durableDataDir: "/data/prospect-radar",
        publicService: true,
        publicServiceAuthRequired: false,
      }),
    ).toThrow();
    const config = validateFlyRuntime({
      httpPort: 3000,
      durableDataDir: "/data/prospect-radar",
      publicService: true,
      publicServiceAuthRequired: true,
    });
    expect(config.publicServiceAuthRequired).toBe(true);
  });

  it("rejects invalid ports", () => {
    expect(() =>
      validateFlyRuntime({ httpPort: -1, durableDataDir: "/data/prospect-radar" }),
    ).toThrow();
    expect(() =>
      validateFlyRuntime({ httpPort: 1.5, durableDataDir: "/data/prospect-radar" }),
    ).toThrow();
    expect(() =>
      validateFlyRuntime({ httpPort: "abc", durableDataDir: "/data/prospect-radar" }),
    ).toThrow();
  });

  it("rejects unsafe durable paths", () => {
    expect(() =>
      validateFlyRuntime({ httpPort: 3000, durableDataDir: "/tmp/data" }),
    ).toThrow();
    expect(() =>
      validateFlyRuntime({ httpPort: 3000, durableDataDir: "/data/../etc" }),
    ).toThrow();
    expect(() =>
      validateFlyRuntime({ httpPort: 3000, durableDataDir: "data/prospect-radar" }),
    ).toThrow();
  });

  it("keeps the worker private and defines separate web and worker entry points sharing the durable data path", () => {
    const config = validateFlyRuntime({
      httpPort: 3000,
      durableDataDir: "/data/prospect-radar",
    });
    expect(config.workerPrivate).toBe(true);
    expect(config.workerCommand).toBe("node dist/jobs/worker.js");
    const entries = getFlyEntryPoints(config);
    expect(entries.map((entry) => entry.name)).toEqual(["web", "worker"]);
    expect(entries[0]).toMatchObject({
      name: "web",
      command: "node dist/server.js",
      httpPort: 3000,
    });
    expect(entries[1]).toMatchObject({
      name: "worker",
      command: "node dist/jobs/worker.js",
    });
    for (const entry of entries) {
      expect(entry.durableDataDir).toBe("/data/prospect-radar");
    }
    const workerEntry = getWorkerEntryPoint(config);
    expect(workerEntry.name).toBe("worker");
    expect(workerEntry.command).toBe("node dist/jobs/worker.js");
    expect(workerEntry.durableDataDir).toBe("/data/prospect-radar");
  });

  it("exposes a safe health response without workspace data", () => {
    const config = validateFlyRuntime({
      httpPort: 3000,
      durableDataDir: "/data/prospect-radar",
    });
    const health = getFlyRuntimeHealth(config);
    expect(health).toEqual({
      serviceName: "prospect-radar",
      httpPort: 3000,
      workerPrivate: true,
      publicService: false,
      durableDataDir: "/data/prospect-radar",
    });
    expect(Object.keys(health)).not.toContain("workspace");
  });

  it("restarts against a temporary durable directory", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-fly-runtime-"));
    const file = path.join(dir, "fly-runtime.sqlite");
    const first = openDatabase(file);
    first.sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run("w1", "Workspace", new Date().toISOString());
    closeDatabase(first.sqlite);

    const second = openDatabase(file);
    const row = second.sqlite
      .prepare("SELECT name FROM workspaces WHERE id = ?")
      .get("w1") as { name: string } | undefined;
    expect(row?.name).toBe("Workspace");
    closeDatabase(second.sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("isDurablePath accepts only validated durable paths", () => {
    expect(isDurablePath("/data/prospect-radar")).toBe(true);
    expect(isDurablePath("/tmp/data")).toBe(false);
    expect(isDurablePath("/data/../etc")).toBe(false);
    expect(isDurablePath("data/prospect-radar")).toBe(false);
  });
});
