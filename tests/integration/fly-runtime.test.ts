import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import {
  validateFlyRuntime,
  getFlyEntryPoints,
  getFlyRuntimeHealth,
} from "@/integrations/fly/runtime";
import { getWorkerEntryPoint, startWorker, resolveWorkerDbPath } from "@/jobs/worker";
import { enqueueJob } from "@/jobs/store";
import { openDatabase, closeDatabase } from "@/db/client";
import { isDurablePath, runtimeConfig } from "@/lib/config";
import { GET } from "@/app/api/fly/health/route";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForExit(child: ReturnType<typeof spawn>): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, 5000);
    child.on("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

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

  it("accepts a Sprite durable path under the configured root", () => {
    const config = validateFlyRuntime({
      httpPort: 3000,
      durableRoot: "/home/sprite",
      durableDataDir: "/home/sprite/prospect-radar/data",
    });
    expect(config.durableDataDir).toBe("/home/sprite/prospect-radar/data");
    expect(getFlyRuntimeHealth(config).durableDataDir).toBe("/home/sprite/prospect-radar/data");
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

  it("claims and records a durable job from the shared database", async () => {
    const dir = tempDir();
    const dbPath = path.join(dir, "jobs.sqlite");
    const seed = openDatabase(dbPath);
    seed.sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run("w1", "Workspace", new Date().toISOString());
    const job = enqueueJob(seed.sqlite, {
      workspaceId: "w1",
      kind: "test.unsupported",
      payload: {},
      dedupeKey: "worker-test",
    }).job;
    closeDatabase(seed.sqlite);
    const handle = await startWorker({ dbPath, pollMs: 50 });
    let state = "queued";
    for (let attempt = 0; attempt < 40 && state === "queued"; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      const check = openDatabase(dbPath);
      state =
        (check.sqlite.prepare("SELECT state FROM jobs WHERE id = ?").get(job.id) as {
          state: string;
        })?.state ?? "queued";
      closeDatabase(check.sqlite);
    }
    await handle.close();
    expect(state).toBe("failed");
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

  it("starts the web process with its documented command", async () => {
    const port = 3987;
    const child = spawn("npx", ["next", "start", "-p", String(port)], {
      cwd: process.cwd(),
      shell: true,
      env: { ...process.env, PORT: String(port) },
    });
    try {
      const deadline = Date.now() + 20000;
      let responded = false;
      while (Date.now() < deadline) {
        try {
          const response = await fetch(`http://127.0.0.1:${port}/login`);
          if (response.ok) {
            responded = true;
            break;
          }
        } catch {}
        await sleep(250);
      }
      expect(responded).toBe(true);
    } finally {
      child.kill("SIGTERM");
      await waitForExit(child);
    }
  }, 30000);

  it("starts the worker process with its documented command and the configured database path", async () => {
    const dir = tempDir();
    const child = spawn("npx", ["tsx", "src/jobs/worker.ts"], {
      cwd: process.cwd(),
      shell: true,
      env: { ...process.env, PROSPECT_RADAR_DATA_DIR: dir },
    });
    try {
      const dbPath = path.join(dir, "prospect-radar.sqlite");
      const deadline = Date.now() + 20000;
      let created = false;
      while (Date.now() < deadline) {
        if (fs.existsSync(dbPath)) {
          created = true;
          break;
        }
        await sleep(250);
      }
      expect(created).toBe(true);
    } finally {
      child.kill("SIGTERM");
      await waitForExit(child);
    }
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {}
  }, 30000);

  it("isDurablePath accepts only validated durable paths", () => {
    expect(isDurablePath("/data/prospect-radar")).toBe(true);
    expect(isDurablePath("/tmp/data")).toBe(false);
    expect(isDurablePath("/data/../etc")).toBe(false);
    expect(isDurablePath("data/prospect-radar")).toBe(false);
  });
});
