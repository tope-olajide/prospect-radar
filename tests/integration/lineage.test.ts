import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import { addEvidenceItem, upsertEvidenceFile } from "@/modules/evidence";
import {
  affectedTargets,
  flagDeselectedBoxFiles,
  flagFactDependents,
  flagEvidenceVersionConflicts,
  linkFactEvidence,
  listFactEvidence,
  listReviewFlags,
  registerDocumentFactRefs,
} from "@/modules/evidence/lineage";
import { insertProfileFact } from "@/modules/profile";

const workspaceId = "w1";
let sqlite: Database.Database;
let dir: string;

function seed(): {
  profileId: string;
  factId: string;
  fileId: string;
  itemId: string;
  version: string;
} {
  const profileId = "p1";
  sqlite.prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)").run(
    workspaceId,
    "Workspace",
    new Date().toISOString(),
  );
  sqlite
    .prepare("INSERT INTO profiles (id, workspace_id, timezone, updated_at) VALUES (?, ?, ?, ?)")
    .run(profileId, workspaceId, "UTC", new Date().toISOString());
  const version = "v1";
  const fileId = upsertEvidenceFile(sqlite, {
    workspaceId,
    boxFileId: "box-file",
    boxVersion: version,
    folderId: "root",
    name: "Company brief.txt",
    mime: "text/plain",
    size: 40,
  });
  const itemId = addEvidenceItem(sqlite, {
    evidenceFileId: fileId,
    type: "text_line",
    text: "The company was founded in 2019 in Lagos.",
    sourceLocation: { line: 1 },
    confidence: 1,
    contentHash: "hash-1",
  });
  const factId = insertProfileFact(sqlite, {
    profileId,
    type: "summary",
    key: "Company founded",
    value: "2019",
    sourceType: "box",
    confidence: 0.9,
    status: "confirmed",
  });
  linkFactEvidence(sqlite, {
    workspaceId,
    profileFactId: factId,
    evidenceItemId: itemId,
    evidenceFileId: fileId,
    boxVersion: version,
    relationship: "supports",
    sourceLocation: { line: 1 },
  });
  return { profileId, factId, fileId, itemId, version };
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-lineage-"));
  sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
});

afterEach(() => {
  closeDatabase(sqlite);
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("evidence lineage", () => {
  it("traces a fact to the exact evidence item and source version", () => {
    const { factId, fileId, itemId, version } = seed();
    const evidence = listFactEvidence(sqlite, workspaceId, factId);
    expect(evidence).toHaveLength(1);
    expect(evidence[0]).toMatchObject({
      evidenceFileId: fileId,
      evidenceItemId: itemId,
      boxVersion: version,
      relationship: "supports",
    });
    expect(evidence[0].text).toContain("founded in 2019");
  });

  it("flags generated documents by stored fact references only", () => {
    const { factId, fileId, version } = seed();
    sqlite
      .prepare(
        `INSERT INTO generated_documents
          (id, workspace_id, type, content, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run("doc1", workspaceId, "proposal", "Draft that cites the fact.", "draft", new Date().toISOString(), new Date().toISOString());
    registerDocumentFactRefs(sqlite, {
      documentId: "doc1",
      workspaceId,
      profileFactId: factId,
      evidenceFileId: fileId,
      boxVersion: version,
    });
    expect(affectedTargets(sqlite, workspaceId, factId)).toEqual({
      documentIds: ["doc1"],
      assessmentIds: [],
    });
    expect(flagFactDependents(sqlite, workspaceId, factId, "cited_fact_changed", undefined)).toBe(1);
    expect(flagFactDependents(sqlite, workspaceId, factId, "cited_fact_changed", undefined)).toBe(0);
    const flags = listReviewFlags(sqlite, workspaceId);
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({
      entityType: "document",
      entityId: "doc1",
      reason: "cited_fact_changed",
      status: "open",
    });
  });

  it("flags only facts linked to an older version and adds a conflict citation", () => {
    const { factId, fileId, version } = seed();
    sqlite
      .prepare(
        `INSERT INTO generated_documents
          (id, workspace_id, type, content, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run("doc1", workspaceId, "proposal", "Draft that cites the fact.", "draft", new Date().toISOString(), new Date().toISOString());
    registerDocumentFactRefs(sqlite, {
      documentId: "doc1",
      workspaceId,
      profileFactId: factId,
      evidenceFileId: fileId,
      boxVersion: version,
    });
    const newFileId = upsertEvidenceFile(sqlite, {
      workspaceId,
      boxFileId: "box-file",
      boxVersion: "v2",
      folderId: "root",
      name: "Company brief.txt",
      mime: "text/plain",
      size: 40,
    });
    addEvidenceItem(sqlite, {
      evidenceFileId: newFileId,
      type: "text_line",
      text: "The company was founded in 2020 in Lagos.",
      sourceLocation: { line: 1 },
      confidence: 1,
      contentHash: "hash-2",
    });
    expect(
      flagEvidenceVersionConflicts(sqlite, {
        workspaceId,
        boxFileId: "box-file",
        newEvidenceFileId: newFileId,
        newBoxVersion: "v2",
      }),
    ).toBe(1);
    const links = listFactEvidence(sqlite, workspaceId, factId);
    expect(links.some((link) => link.relationship === "conflicts")).toBe(true);
    expect(links[0].boxVersion).toBe(version);
    const flag = listReviewFlags(sqlite, workspaceId).find(
      (item) => item.reason === "evidence_version_changed",
    );
    expect(flag).toBeTruthy();
    expect((flag?.detail as { previousVersion?: string }).previousVersion).toBe("v1");
  });

  it("records a deselection and flags only drafts linked to the deselected evidence", () => {
    const { factId, fileId, version } = seed();
    sqlite
      .prepare(
        `INSERT INTO generated_documents
          (id, workspace_id, type, content, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run("doc1", workspaceId, "proposal", "Draft that cites the fact.", "draft", new Date().toISOString(), new Date().toISOString());
    registerDocumentFactRefs(sqlite, {
      documentId: "doc1",
      workspaceId,
      profileFactId: factId,
      evidenceFileId: fileId,
      boxVersion: version,
    });
    expect(flagDeselectedBoxFiles(sqlite, workspaceId, ["box-file"])).toBe(2);
    expect(flagDeselectedBoxFiles(sqlite, workspaceId, ["box-file"])).toBe(0);
    const flags = listReviewFlags(sqlite, workspaceId);
    expect(flags.map((flag) => flag.reason)).toEqual([
      "evidence_deselected",
      "evidence_deselected",
    ]);
    expect(flags.some((flag) => flag.entityType === "evidence_file")).toBe(true);
    expect(flags.some((flag) => flag.entityType === "document")).toBe(true);
  });

  it("does not infer a link from a matching file name", () => {
    const { factId } = seed();
    const newFileId = upsertEvidenceFile(sqlite, {
      workspaceId,
      boxFileId: "unlinked-file",
      boxVersion: "v1",
      folderId: "root",
      name: "Company brief.txt",
      mime: "text/plain",
      size: 40,
    });
    addEvidenceItem(sqlite, {
      evidenceFileId: newFileId,
      type: "text_line",
      text: "Unrelated content.",
      sourceLocation: { line: 1 },
      confidence: 1,
      contentHash: "hash-3",
    });
    expect(listFactEvidence(sqlite, workspaceId, factId)).toHaveLength(1);
    expect(
      flagEvidenceVersionConflicts(sqlite, {
        workspaceId,
        boxFileId: "box-file",
        newEvidenceFileId: newFileId,
        newBoxVersion: "v1",
      }),
    ).toBe(0);
  });
});
