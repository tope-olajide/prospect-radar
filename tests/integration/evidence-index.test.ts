import { afterEach, beforeEach, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import { BoxGatewayError, type BoxFile } from "@/integrations/box";
import { persistConsent } from "@/modules/box";
import { processBoxIndexJob } from "@/modules/evidence/indexer";
import { listEvidenceItems, searchEvidence } from "@/modules/evidence";
import { listFactEvidence } from "@/modules/evidence/lineage";
import { enqueueJob, getRun, createRun } from "@/jobs/store";
import { processNextJob } from "@/jobs/worker";
import { fakeBoxClient } from "../helpers/box-fake";
import { ParserError } from "@/modules/evidence/parsers";

const workspaceId = "w1";

function seed(sqlite: Database.Database): void {
  sqlite.prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)").run(
    workspaceId,
    "Workspace",
    new Date().toISOString(),
  );
  sqlite
    .prepare("INSERT INTO profiles (id, workspace_id, timezone, updated_at) VALUES (?, ?, ?, ?)")
    .run("p1", workspaceId, "UTC", new Date().toISOString());
  persistConsent(sqlite, {
    workspaceId,
    rootFolderId: "root",
    allowedFolderIds: ["root"],
    selectedFileIds: ["file1"],
    autoSaveEnabled: false,
  });
}

function file(overrides: Partial<BoxFile> = {}): BoxFile {
  return {
    id: "file1",
    name: "brief.txt",
    size: 18,
    mime: "text/plain",
    versionId: "v1",
    sha1: null,
    parentId: "child",
    modifiedAt: null,
    ...overrides,
  };
}

describe("Box evidence indexing", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-evidence-index-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
    seed(sqlite);
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("indexes extracted text, records a source location, and proposes a fact without confirming it", async () => {
    const bytes = Buffer.from("Prospect Radar builds evidence-backed proposals.");
    const boxFile = file({ sha1: crypto.createHash("sha1").update(bytes).digest("hex") });
    const result = await processBoxIndexJob(
      sqlite,
      fakeBoxClient({ file: boxFile, bytes }),
      {
        workspaceId,
        payload: {
          boxFileId: "file1",
          fileName: boxFile.name,
          boxVersion: "v1",
          expectedVersion: "v1",
        },
      },
    );
    expect(result.itemCount).toBeGreaterThan(0);
    expect(result.proposedFactId).toBeTruthy();
    expect(result.usedOcr).toBe(false);
    const items = listEvidenceItems(sqlite, result.evidenceFileId, workspaceId);
    expect(items[0].text).toContain("evidence-backed proposals");
    expect(items[0].sourceLocation).toHaveProperty("line");
    const facts = sqlite
      .prepare("SELECT status, source_type FROM profile_facts WHERE id = ?")
      .get(result.proposedFactId) as { status: string; source_type: string };
    expect(facts).toEqual({ status: "proposed", source_type: "box" });
    expect(listFactEvidence(sqlite, workspaceId, result.proposedFactId!)).toHaveLength(1);
  });

  it("rejects a moved file when live ancestry no longer reaches the approved folder", async () => {
    const box = fakeBoxClient({
      file: file({ parentId: "moved" }),
      bytes: "text",
      folders: {
        root: { id: "root", name: "Approved", parentId: null },
        moved: { id: "moved", name: "Moved", parentId: "elsewhere" },
        elsewhere: { id: "elsewhere", name: "Elsewhere", parentId: null },
      },
    });
    await expect(
      processBoxIndexJob(sqlite, box, {
        workspaceId,
        payload: { boxFileId: "file1", fileName: "brief.txt", boxVersion: "v1" },
      }),
    ).rejects.toMatchObject({ code: "BOX_RESTRICTED" });
    expect(
      (sqlite.prepare("SELECT COUNT(*) AS count FROM evidence_files").get() as { count: number }).count,
    ).toBe(0);
  });

  it("rejects a version that no longer matches the user's selection", async () => {
    await expect(
      processBoxIndexJob(sqlite, fakeBoxClient({ file: file(), bytes: "text" }), {
        workspaceId,
        payload: {
          boxFileId: "file1",
          fileName: "brief.txt",
          boxVersion: "v1",
          expectedVersion: "v2",
        },
      }),
    ).rejects.toMatchObject({ code: "BOX_NOT_FOUND" });
    expect(
      (sqlite.prepare("SELECT COUNT(*) AS count FROM evidence_items").get() as { count: number }).count,
    ).toBe(0);
  });

  it("leaves no partial evidence when a parser rejects a damaged file", async () => {
    const box = fakeBoxClient({ file: file({ name: "damaged.pdf" }), bytes: "not a PDF" });
    await expect(
      processBoxIndexJob(sqlite, box, {
        workspaceId,
        payload: { boxFileId: "file1", fileName: "damaged.pdf", boxVersion: "v1" },
      }),
    ).rejects.toBeInstanceOf(ParserError);
    expect(
      (sqlite.prepare("SELECT COUNT(*) AS count FROM evidence_files").get() as { count: number }).count,
    ).toBe(0);
  });

  it("retries one transient provider failure and then completes the durable job", async () => {
    const boxFile = file({ sha1: null });
    const box = fakeBoxClient({
      file: boxFile,
      bytes: "Retry-safe evidence.",
    });
    const originalDownload = box.downloadFile.bind(box);
    let downloads = 0;
    box.downloadFile = async () => {
      downloads += 1;
      if (downloads === 1) {
        throw new BoxGatewayError("BOX_RETRYABLE", "Temporary Box outage.", true);
      }
      return originalDownload("file1", "v1");
    };
    const job = enqueueJob(sqlite, {
      workspaceId,
      kind: "box.index",
      dedupeKey: "test-proof",
      payload: {
        boxFileId: "file1",
        fileName: "brief.txt",
        boxVersion: "v1",
        expectedVersion: "v1",
      },
    }).job;
    const runId = createRun(sqlite, { workspaceId, kind: "box.index", jobIds: [job.id] });
    const resolveBox = async () => ({
      state: "connected",
      message: "Box connected",
      client: box,
    });
    expect(await processNextJob(sqlite, { resolveBox })).toBe("retried");
    const queued = sqlite
      .prepare("SELECT state, available_at FROM jobs WHERE id = ?")
      .get(job.id) as { state: string; available_at: string };
    expect(queued.state).toBe("queued");
    sqlite
      .prepare("UPDATE jobs SET available_at = ? WHERE id = ?")
      .run(new Date(0).toISOString(), job.id);
    expect(await processNextJob(sqlite, { resolveBox })).toBe("completed");
    expect(getRun(sqlite, workspaceId, runId)?.status).toBe("completed");
  });

  it("does not duplicate a version or overwrite a confirmed fact on reindex", async () => {
    const boxFile = file({ parentId: "root", name: "brief.txt" });
    const box = fakeBoxClient({
      file: boxFile,
      bytes: "Confirmed evidence stays confirmed.",
      folders: { root: { id: "root", name: "Approved", parentId: null } },
    });
    const input = {
      workspaceId,
      payload: {
        boxFileId: boxFile.id,
        fileName: boxFile.name,
        boxVersion: boxFile.versionId,
        expectedVersion: boxFile.versionId,
      },
    };
    const first = await processBoxIndexJob(sqlite, box, input);
    sqlite
      .prepare("UPDATE profile_facts SET status = 'confirmed', confirmed_at = ? WHERE id = ?")
      .run(new Date().toISOString(), first.proposedFactId);
    const second = await processBoxIndexJob(sqlite, box, input);
    expect(second.evidenceFileId).toBe(first.evidenceFileId);
    expect(second.itemCount).toBe(first.itemCount);
    expect(
      (
        sqlite.prepare("SELECT COUNT(*) AS count FROM evidence_files").get() as { count: number }
      ).count,
    ).toBe(1);
    expect(
      (
        sqlite.prepare("SELECT COUNT(*) AS count FROM profile_facts").get() as { count: number }
      ).count,
    ).toBe(1);
    expect(
      (
        sqlite
          .prepare("SELECT status FROM profile_facts WHERE id = ?")
          .get(first.proposedFactId) as { status: string }
      ).status,
    ).toBe("confirmed");
    expect(listFactEvidence(sqlite, workspaceId, first.proposedFactId!)).toHaveLength(1);
  });

  it("keeps a successful file searchable when another selected file fails", async () => {
    persistConsent(sqlite, {
      workspaceId,
      rootFolderId: "root",
      allowedFolderIds: ["root"],
      selectedFileIds: ["file1", "file2"],
      autoSaveEnabled: false,
    });
    const good = fakeBoxClient({
      file: file({ id: "file1", parentId: "root", name: "good.txt" }),
      bytes: "Partial evidence survives restart.",
      folders: { root: { id: "root", name: "Approved", parentId: null } },
    });
    const box = Object.assign({}, good, {
      getFile: async (id: string) => {
        if (id === "file2") {
          throw new BoxGatewayError("BOX_RESTRICTED", "That file is outside the approved scope.");
        }
        return file({ id: "file1", parentId: "root", name: "good.txt" });
      },
    });
    const one = enqueueJob(sqlite, {
      workspaceId,
      kind: "box.index",
      dedupeKey: "partial-one",
      availableAt: "2026-01-01T00:00:00.000Z",
      payload: { boxFileId: "file1", fileName: "good.txt", boxVersion: "v1", expectedVersion: "v1" },
    }).job;
    const two = enqueueJob(sqlite, {
      workspaceId,
      kind: "box.index",
      dedupeKey: "partial-two",
      availableAt: "2026-01-02T00:00:00.000Z",
      payload: { boxFileId: "file2", fileName: "bad.txt", boxVersion: "v1", expectedVersion: "v1" },
    }).job;
    const runId = createRun(sqlite, { workspaceId, kind: "box.index", jobIds: [one.id, two.id] });
    const resolveBox = async () => ({ state: "connected", message: "Box connected", client: box });
    expect(await processNextJob(sqlite, { resolveBox })).toBe("completed");
    expect(await processNextJob(sqlite, { resolveBox })).toBe("failed");
    const run = getRun(sqlite, workspaceId, runId);
    expect(run?.status).toBe("completed_with_errors");
    expect(run?.total).toBe(2);
    expect(run?.completed).toBe(1);
    expect(run?.failed).toBe(1);
    expect(run?.jobs.find((job) => job.fileId === "file2")?.lastError).toContain("BOX_RESTRICTED");

    closeDatabase(sqlite);
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
    expect(searchEvidence(sqlite, workspaceId, "Partial evidence").some((item) => item.text.includes("restart"))).toBe(true);
  });

  it("fails a job without writes when authorization must be renewed", async () => {
    const box = fakeBoxClient({ file: file(), bytes: "text" });
    box.getFile = async () => {
      throw new BoxGatewayError("BOX_REAUTH", "Box access has expired.");
    };
    const job = enqueueJob(sqlite, {
      workspaceId,
      kind: "box.index",
      dedupeKey: "reauth-proof",
      payload: { boxFileId: "file1", fileName: "brief.txt", boxVersion: "v1" },
    }).job;
    expect(
      await processNextJob(sqlite, {
        resolveBox: async () => ({ state: "connected", message: "Box connected", client: box }),
      }),
    ).toBe("failed");
    const state = sqlite
      .prepare("SELECT state, last_error FROM jobs WHERE id = ?")
      .get(job.id) as { state: string; last_error: string };
    expect(state.state).toBe("failed");
    expect(state.last_error).toContain("BOX_REAUTH");
    expect(
      (sqlite.prepare("SELECT COUNT(*) AS count FROM evidence_files").get() as { count: number }).count,
    ).toBe(0);
  });
});
