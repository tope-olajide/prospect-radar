import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { openDatabase, closeDatabase } from "@/db/client";
import { backupDatabase } from "@/lib/sqlite-backup";

describe("SQLite backup utility", () => {
  it("creates a consistent, integrity-checked backup with critical counts", async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pr-backup-"));
    const sourcePath = path.join(directory, "prospect-radar.sqlite");
    const destinationPath = path.join(directory, "backups", "backup.sqlite");
    const { sqlite } = openDatabase(sourcePath);
    sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run("ws_backup", "Backup test", "2026-12-30T00:00:00.000Z");
    closeDatabase(sqlite);

    const result = await backupDatabase({ sourcePath, destinationPath });
    expect(result.integrity).toBe("ok");
    expect(result.counts.workspaces).toBe(1);
    expect(result.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.bytes).toBeGreaterThan(0);
    expect(fs.existsSync(destinationPath)).toBe(true);

    const restore = new Database(destinationPath, { readonly: true });
    try {
      expect(restore.pragma("integrity_check", { simple: true })).toBe("ok");
      expect(
        (restore.prepare("SELECT COUNT(*) AS count FROM workspaces").get() as { count: number })
          .count,
      ).toBe(1);
    } finally {
      restore.close();
    }
  });

  it("refuses to overwrite an existing backup", async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pr-backup-"));
    const sourcePath = path.join(directory, "prospect-radar.sqlite");
    const destinationPath = path.join(directory, "backup.sqlite");
    const { sqlite } = openDatabase(sourcePath);
    closeDatabase(sqlite);
    fs.writeFileSync(destinationPath, "occupied");

    await expect(backupDatabase({ sourcePath, destinationPath })).rejects.toThrow(
      "already exists",
    );
  });
});
