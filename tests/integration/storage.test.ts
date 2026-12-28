import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";

describe("storage", () => {
  const tmpFiles: string[] = [];
  afterEach(() => {
    for (const f of tmpFiles.splice(0)) {
      try { fs.rmSync(path.dirname(f), { recursive: true, force: true }); } catch {}
    }
  });

  function tempDb(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-"));
    const file = path.join(dir, "test.sqlite");
    tmpFiles.push(file);
    return file;
  }

  it("I36.3 - restart restores records", () => {
    const file = tempDb();
    const first = openDatabase(file);
    expect(first.sqlite.pragma("journal_mode", { simple: true })).toBe("wal");
    expect(first.sqlite.pragma("foreign_keys", { simple: true })).toBe(1);
    first.sqlite.prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)").run("w1", "Workspace", new Date().toISOString());
    closeDatabase(first.sqlite);

    const second = openDatabase(file);
    const row = second.sqlite.prepare("SELECT name FROM workspaces WHERE id = ?").get("w1") as { name: string };
    expect(row.name).toBe("Workspace");
    closeDatabase(second.sqlite);
  });
});
