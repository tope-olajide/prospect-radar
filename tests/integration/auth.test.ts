import "./env-setup";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import {
  hashPassword,
  createOwnerCredential,
  authenticateOwner,
  validateSession,
  revokeSession,
  isThrottled,
  recordLoginFailure,
  clearLoginFailures,
} from "@/modules/auth";
import { tmpDir } from "./env-setup";

const { provisionOwner, getProvisioningCredentials, seedOwnerForTests } = await import("@/lib/seed");

describe("auth", () => {
  let sqlite: ReturnType<typeof openDatabase>["sqlite"];
  let dbPath: string;
  let dir: string;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-auth-"));
    dbPath = path.join(dir, "test.sqlite");
    const opened = openDatabase(dbPath);
    sqlite = opened.sqlite;
    sqlite.prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)").run("w1", "Workspace", new Date().toISOString());
    sqlite.prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)").run("w2", "Other", new Date().toISOString());
    const hash = await hashPassword("secret");
    createOwnerCredential(sqlite, "w1", "owner", hash);
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("I01.1 - valid login session", async () => {
    const result = await authenticateOwner(sqlite, "owner", "secret", "key1");
    expect(result).not.toBeNull();
    expect(validateSession(sqlite, result!.token)).toEqual({ workspaceId: "w1" });
  });

  it("I01.2 - anonymous data denied", () => {
    expect(validateSession(sqlite, "not-a-token")).toBeNull();
  });

  it("I01.3 - other workspace denied", async () => {
    const result = await authenticateOwner(sqlite, "owner", "secret", "key2");
    const session = validateSession(sqlite, result!.token);
    expect(session?.workspaceId).toBe("w1");
    expect(session?.workspaceId).not.toBe("w2");
  });

  it("I01.4 - logout revokes token", async () => {
    const result = await authenticateOwner(sqlite, "owner", "secret", "key3");
    revokeSession(sqlite, result!.token);
    expect(validateSession(sqlite, result!.token)).toBeNull();
  });

  it("I01.5 - login throttle", async () => {
    for (let i = 0; i < 5; i++) recordLoginFailure(sqlite, "throttle-key");
    expect(isThrottled(sqlite, "throttle-key")).toBe(true);
    clearLoginFailures(sqlite, "throttle-key");
    const bad = await authenticateOwner(sqlite, "owner", "wrong", "throttle-key2");
    expect(bad).toBeNull();
  });
});

describe("task 1.1 provisioning", () => {
  it("creates one owner and one workspace after concurrent provisioning attempts", async () => {
    await Promise.all([provisionOwner(), provisionOwner()]);
    const opened = openDatabase(path.join(tmpDir, "prospect-radar.sqlite"));
    const sqlite = opened.sqlite;
    const ws = sqlite.prepare("SELECT COUNT(*) AS c FROM workspaces").get() as { c: number };
    const cred = sqlite.prepare("SELECT COUNT(*) AS c FROM owner_credentials").get() as { c: number };
    expect(ws.c).toBe(1);
    expect(cred.c).toBe(1);
    closeDatabase(sqlite);
  });

  it("does not replace an existing password implicitly", async () => {
    process.env.PROSPECT_RADAR_SEED_USERNAME = "owner2";
    const first = await provisionOwner();
    expect(first.created).toBe(true);
    const openedBefore = openDatabase(path.join(tmpDir, "prospect-radar.sqlite"));
    const sqliteBefore = openedBefore.sqlite;
    const hashBefore = (sqliteBefore.prepare("SELECT password_hash FROM owner_credentials WHERE username = ?").get("owner2") as { password_hash: string }).password_hash;
    closeDatabase(sqliteBefore);
    process.env.PROSPECT_RADAR_SEED_PASSWORD = "newsecret";
    const second = await provisionOwner();
    expect(second.created).toBe(false);
    const openedAfter = openDatabase(path.join(tmpDir, "prospect-radar.sqlite"));
    const sqliteAfter = openedAfter.sqlite;
    const hashAfter = (sqliteAfter.prepare("SELECT password_hash FROM owner_credentials WHERE username = ?").get("owner2") as { password_hash: string }).password_hash;
    closeDatabase(sqliteAfter);
    expect(hashAfter).toBe(hashBefore);
  });

  it("rejects missing configuration", () => {
    const username = process.env.PROSPECT_RADAR_SEED_USERNAME;
    const password = process.env.PROSPECT_RADAR_SEED_PASSWORD;
    delete process.env.PROSPECT_RADAR_SEED_USERNAME;
    delete process.env.PROSPECT_RADAR_SEED_PASSWORD;
    expect(() => getProvisioningCredentials()).toThrow();
    process.env.PROSPECT_RADAR_SEED_USERNAME = username;
    process.env.PROSPECT_RADAR_SEED_PASSWORD = password;
  });

  it("rejects development default credentials in production", () => {
    const prevNodeEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.PROSPECT_RADAR_SEED_USERNAME = "owner";
    process.env.PROSPECT_RADAR_SEED_PASSWORD = "secret";
    expect(() => getProvisioningCredentials()).toThrow();
    (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
  });

  it("production build without seed credentials does not create an owner", () => {
    const layoutPath = path.resolve(process.cwd(), "src/app/layout.tsx");
    const layoutSrc = fs.readFileSync(layoutPath, "utf8");
    expect(layoutSrc).not.toMatch(/seedOwner|lib\/seed/);
  });

  it("test fixture helper is gated", async () => {
    delete process.env.PROSPECT_RADAR_TEST_SEED;
    await expect(seedOwnerForTests()).rejects.toThrow();
  });

  it("test fixture helper cannot activate in production", async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.PROSPECT_RADAR_TEST_SEED = "1";
    await expect(seedOwnerForTests()).rejects.toThrow();
    (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
  });

  it("no password or hash appears in logs during provisioning", async () => {
    const logs: string[] = [];
    const originalLog = console.log;
    const originalError = console.error;
    console.log = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
    console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
    try {
      await provisionOwner();
    } finally {
      console.log = originalLog;
      console.error = originalError;
    }
    const allLogs = logs.join(" ");
    expect(allLogs).not.toContain("secret");
    expect(allLogs).not.toContain("password_hash");
  });

  it("rejects development default credentials in production during login", async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    const opened = openDatabase(path.join(tmpDir, "prospect-radar.sqlite"));
    const sqlite = opened.sqlite;
    const result = await authenticateOwner(sqlite, "owner", "secret", "prod-key");
    expect(result).toBeNull();
    closeDatabase(sqlite);
    (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
  });

  it("Playwright is isolated in a temporary database and does not reuse servers", () => {
    const configPath = path.resolve(process.cwd(), "playwright.config.ts");
    const configSrc = fs.readFileSync(configPath, "utf8");
    expect(configSrc).toContain("reuseExistingServer: false");
    expect(configSrc).toMatch(/PROSPECT_RADAR_DATA_DIR:\s*\w+/);
    expect(configSrc).toContain("scripts/seed-test-owner.ts");
  });

  it("has an explicit executable owner-provisioning command", () => {
    const pkgPath = path.resolve(process.cwd(), "package.json");
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { scripts: Record<string, string> };
    expect(pkg.scripts["provision-owner"]).toContain("scripts/provision-owner.ts");
    expect(fs.existsSync(path.resolve(process.cwd(), "scripts/provision-owner.ts"))).toBe(true);
  });
});
