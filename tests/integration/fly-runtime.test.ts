import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  validateFlyRuntime,
  getFlyEntryPoints,
  getFlyRuntimeHealth,
} from "@/integrations/fly/runtime";
import { getWorkerEntryPoint, startWorker, resolveWorkerDbPath } from "@/jobs/worker";
import { openDatabase, closeDatabase } from "@/db/client";
import { isDurablePath, runtimeConfig } from "@/lib/config";
import { GET } from "@/app/api/fly/health/route";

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

  it("rejects a worker configuration that exposes the worker publicly", () => {
    expect(() =>
      validateFlyRuntime({
        httpPort: 3000,
        durableDataDir: "/data/prospect-radar",
        workerPrivate: false,
      }),
    ).toThrow();
  });

  it("keeps the worker private and defines separate web and worker entry points sharing the durable data path", () => {
    const config = validateFlyRuntime({
      httpPort: 3000,
      durableDataDir: "/data/prospect-radar",
    });
    expect(config.workerPrivate).toBe(true);
    expect(config.workerCommand).toBe("tsx src/jobs/worker.ts");
    const entries = getFlyEntryPoints(config);
    expect(entries.map((entry) => entry.name)).toEqual(["web", "worker"]);
    expect(entries[0]).toMatchObject({
      name: "web",
      command: "next start",
      httpPort: 3000,
    });
    expect(entries[1]).toMatchObject({
      name: "worker",
      command: "tsx src/jobs/worker.ts",
    });
    for (const entry of entries) {
      expect(entry.durableDataDir).toBe("/data/prospect-radar");
    }
    const workerEntry = getWorkerEntryPoint(config);
    expect(workerEntry.name).toBe("worker");
    expect(workerEntry.command).toBe("tsx src/jobs/worker.ts");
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

  function tempDir(): string {
    return fs.mkdtempSync(path.join(os.tmpdir(), "pr-fly-runtime-"));
  }

  it("starts the worker entry point at the configured database path", async () => {
    const dir = tempDir();
    const dbPath = path.join(dir, "worker.sqlite");
    const handle = await startWorker({ dbPath });
    expect(fs.existsSync(dbPath)).toBe(true);
    await handle.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("uses the same configured database path for the web process and the worker", async () => {
    const dir = tempDir();
    const dbPath = path.join(dir, "shared.sqlite");
    const web = openDatabase(dbPath);
    web.sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run("w1", "Workspace", new Date().toISOString());
    closeDatabase(web.sqlite);
    const handle = await startWorker({ dbPath });
    const check = openDatabase(dbPath);
    const row = check.sqlite
      .prepare("SELECT name FROM workspaces WHERE id = ?")
      .get("w1") as { name: string } | undefined;
    expect(row?.name).toBe("Workspace");
    closeDatabase(check.sqlite);
    await handle.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("processes queued jobs and stops on close", async () => {
    const dir = tempDir();
    const dbPath = path.join(dir, "jobs.sqlite");
    const handle = await startWorker({ dbPath });
    handle.store.enqueue({ id: "j1", type: "scan", workspaceId: "w1" });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(handle.store.get("j1")?.status).toBe("completed");
    await handle.close();
    handle.store.enqueue({ id: "j2", type: "scan", workspaceId: "w1" });
    expect(handle.store.get("j2")?.status).toBe("queued");
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("restarts against a temporary durable directory", () => {
    const dir = tempDir();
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

  it("exposes the safe health response through the application runtime route", async () => {
    const response = await GET();
    const body = await response.json();
    expect(body).not.toHaveProperty("workspace");
    expect(body.serviceName).toBe("prospect-radar");
  });

  it("resolves the worker database path from the runtime configuration", () => {
    expect(resolveWorkerDbPath()).toBe(`${runtimeConfig.PROSPECT_RADAR_DATA_DIR}/prospect-radar.sqlite`);
  });

  it("isDurablePath accepts only validated durable paths", () => {
    expect(isDurablePath("/data/prospect-radar")).toBe(true);
    expect(isDurablePath("/tmp/data")).toBe(false);
    expect(isDurablePath("/data/../etc")).toBe(false);
    expect(isDurablePath("data/prospect-radar")).toBe(false);
  });
});
