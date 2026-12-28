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
    for (let i = 0; i < 5; i++) recordLoginFailure("throttle-key");
    expect(isThrottled("throttle-key")).toBe(true);
    clearLoginFailures("throttle-key");
    const bad = await authenticateOwner(sqlite, "owner", "wrong", "throttle-key2");
    expect(bad).toBeNull();
  });
});
