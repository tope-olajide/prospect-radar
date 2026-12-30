import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import { createPacket } from "@/modules/preparation";
import { createManualDraft } from "@/modules/preparation/generate";
import { seedBaseline, seedEvidence } from "./preparation-fixtures";

describe("project proposal drafts", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-project-prep-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("keeps proposal claims grounded and leaves missing scope visible", () => {
    const seed = seedBaseline(sqlite, {
      workspaceId: "w1",
      type: "project",
      title: "Brand system proposal",
      requirements: ["React", "Kubernetes"],
      deliverables: ["Accessible design system"],
    });
    const packet = createPacket(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
    });
    const draft = createManualDraft(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
      packetId: packet.id,
      documentType: "proposal",
    });
    expect(draft.type).toBe("proposal");
    expect(draft.content).toContain("# Proposal");
    expect(draft.content).toContain(seed.factId);
    expect(draft.content).toContain("Gaps to confirm");
    expect(draft.content).not.toMatch(/fixed price|guaranteed|estimated \$\d/i);
    expect(draft.currentRevision.status).toBe("draft");
  });

  it("reads published constraints, labels a supplied rate, and flags unknown scope or expired deadlines", () => {
    const seed = seedBaseline(sqlite, {
      workspaceId: "w1",
      type: "project",
      title: "Expired brand system proposal",
    });
    seedEvidence(sqlite, {
      workspaceId: seed.workspaceId,
      key: "Hourly rate",
      value: "USD 120 / hour",
      fileText: "Our confirmed hourly rate is USD 120 per hour.",
    });
    sqlite
      .prepare(
        `UPDATE opportunities
         SET deadline_at = ?, deliverables_json = '[]', submission_rules = NULL
         WHERE id = ? AND workspace_id = ?`,
      )
      .run("2020-01-01T00:00:00.000Z", seed.opportunityId, seed.workspaceId);
    const packet = createPacket(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
    });
    expect(packet.gaps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ requirement: "Published deadline" }),
        expect.objectContaining({ requirement: "Published scope" }),
        expect.objectContaining({ requirement: "Submission rules" }),
      ]),
    );
    const draft = createManualDraft(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
      packetId: packet.id,
      documentType: "proposal",
    });
    expect(draft.content).toContain("USD 120 / hour");
    expect(draft.content).toContain("Deadline: 2020-01-01T00:00:00.000Z");
    expect(draft.content).toContain("The published deadline has passed");
    expect(draft.content).not.toMatch(/estimated \$\d|guaranteed|fixed price/i);
  });
});
