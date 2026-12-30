import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import {
  addEvidenceItem,
  decodeEvidenceCursor,
  removeEvidenceFile,
  searchEvidencePage,
  upsertEvidenceFile,
} from "@/modules/evidence";

describe("evidence search pagination", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-search-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
    sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run("w1", "Workspace", new Date().toISOString());
    sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run("w2", "Other", new Date().toISOString());
    const fixedSeen = "2026-01-01T00:00:00.000Z";
    for (const id of ["file1", "file2"]) {
      sqlite
        .prepare(
          `INSERT INTO evidence_files
            (id, workspace_id, box_file_id, box_version, folder_id, name, mime, size, checksum, indexed_at, status, last_seen_at)
           VALUES (?, 'w1', ?, 'v1', 'root', ?, 'text/plain', 10, NULL, ?, 'indexed', ?)`,
        )
        .run(id, id, `${id}.txt`, fixedSeen, fixedSeen);
    }
    addEvidenceItem(sqlite, {
      evidenceFileId: "file1",
      type: "text_line",
      text: "alpha one",
      sourceLocation: { line: 1 },
      confidence: 1,
      contentHash: "h1",
    });
    addEvidenceItem(sqlite, {
      evidenceFileId: "file2",
      type: "text_line",
      text: "alpha two",
      sourceLocation: { line: 1 },
      confidence: 1,
      contentHash: "h2",
    });
    addEvidenceItem(sqlite, {
      evidenceFileId: "file2",
      type: "xlsx_row",
      text: "alpha three",
      sourceLocation: { sheet: "Sheet1", row: 1 },
      confidence: 1,
      contentHash: "h3",
    });
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("filters by type and continues from a stable cursor without duplicates", () => {
    const first = searchEvidencePage(sqlite, "w1", "alpha", { limit: 1 });
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBeTruthy();
    const cursor = decodeEvidenceCursor(first.nextCursor!);
    expect(cursor).toBeTruthy();
    const second = searchEvidencePage(sqlite, "w1", "alpha", { limit: 1, cursor });
    expect(second.items).toHaveLength(1);
    expect(second.items[0].id).not.toBe(first.items[0].id);
    expect(second.nextCursor).toBeTruthy();
    const typed = searchEvidencePage(sqlite, "w1", "alpha", { type: "text_line" });
    expect(typed.items).toHaveLength(2);
    expect(typed.items.every((item) => item.type === "text_line")).toBe(true);
  });

  it("does not expose removed or other-workspace evidence", () => {
    const result = searchEvidencePage(sqlite, "w1", "alpha", { limit: 100 });
    const fileTwoItem = result.items.find((item) => item.file.id === "file2")!;
    expect(removeEvidenceFile(sqlite, "w1", "file2")).toBe(true);
    const afterRemoval = searchEvidencePage(sqlite, "w1", "alpha", { limit: 100 });
    expect(afterRemoval.items.some((item) => item.id === fileTwoItem.id)).toBe(false);
    expect(searchEvidencePage(sqlite, "w2", "alpha").items).toHaveLength(0);
    expect(removeEvidenceFile(sqlite, "w2", "file1")).toBe(false);
  });

  it("rejects a malformed cursor instead of silently starting over", () => {
    expect(decodeEvidenceCursor("not-a-cursor")).toBeNull();
    expect(
      decodeEvidenceCursor(Buffer.from(JSON.stringify({ id: "../x", lastSeenAt: "x" })).toString("base64url")),
    ).toBeNull();
  });
});
