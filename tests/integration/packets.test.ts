import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import {
  PreparationError,
  createPacket,
  getPacket,
  listPackets,
  updatePacketSelection,
} from "@/modules/preparation";
import { seedBaseline, seedEvidence, seedOpportunity, seedSecondWorkspace, seedWorkspace } from "./preparation-fixtures";

describe("evidence packets", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-packets-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("includes only confirmed evidence and records unsupported opportunities as gaps", () => {
    const workspaceId = seedWorkspace(sqlite);
    const opportunityId = seedOpportunity(sqlite, {
      workspaceId,
      requirements: ["React", "Kubernetes"],
      deliverables: ["React platform"],
    });
    seedEvidence(sqlite, {
      workspaceId,
      key: "React",
      value: "React",
      fileText: "Production React experience.",
    });
    seedEvidence(sqlite, {
      workspaceId,
      key: "Kubernetes",
      value: "Kubernetes",
      fileText: "Kubernetes cluster operations.",
      confirmed: false,
    });
    const packet = createPacket(sqlite, { workspaceId, opportunityId });
    expect(packet.claims).toHaveLength(1);
    expect(packet.claims[0].value).toBe("React");
    expect(packet.claims[0].boxFileId).toContain("box-");
    expect(packet.gaps.some((gap) => gap.requirement.includes("Kubernetes"))).toBe(true);
  });

  it("rejects explicit evidence that belongs to another workspace without revealing it", () => {
    const workspaceId = seedWorkspace(sqlite);
    const opportunityId = seedOpportunity(sqlite, { workspaceId });
    const other = seedSecondWorkspace(sqlite);
    const otherEvidence = seedEvidence(sqlite, {
      workspaceId: other.workspaceId,
      key: "React",
      value: "React",
      fileText: "Other workspace evidence.",
    });
    expect(() =>
      createPacket(sqlite, {
        workspaceId,
        opportunityId,
        selectedEvidenceIds: [otherEvidence.evidenceItemId],
      }),
    ).toThrowError(PreparationError);
    expect(() => createPacket(sqlite, { workspaceId, opportunityId })).not.toThrow();
  });

  it("versions selection edits without mutating earlier packet versions", () => {
    const baseline = seedBaseline(sqlite, { workspaceId: "w1" });
    const first = createPacket(sqlite, {
      workspaceId: baseline.workspaceId,
      opportunityId: baseline.opportunityId,
    });
    expect(first.version).toBe(1);
    const second = updatePacketSelection(sqlite, {
      workspaceId: baseline.workspaceId,
      packetId: first.id,
      expectedVersion: first.version,
      selectedEvidenceIds: [],
    });
    expect(second.version).toBe(2);
    expect(second.claims).toHaveLength(0);
    expect(getPacket(sqlite, baseline.workspaceId, first.id)?.claims).toHaveLength(1);
    expect(listPackets(sqlite, baseline.workspaceId, baseline.opportunityId)).toHaveLength(2);
  });

  it("re-evaluates requirements when an older packet is reused", () => {
    const baseline = seedBaseline(sqlite, { workspaceId: "w1", requirements: ["React"] });
    const first = createPacket(sqlite, {
      workspaceId: baseline.workspaceId,
      opportunityId: baseline.opportunityId,
    });
    sqlite
      .prepare("UPDATE opportunities SET eligibility_json = ? WHERE id = ?")
      .run(JSON.stringify({ requirements: ["React", "Kubernetes"] }), baseline.opportunityId);
    const reused = createPacket(sqlite, {
      workspaceId: baseline.workspaceId,
      opportunityId: baseline.opportunityId,
      reusePacketId: first.id,
    });
    expect(reused.originPacketId).toBe(first.id);
    expect(reused.gaps.some((gap) => gap.requirement.includes("Kubernetes"))).toBe(true);
  });

  it("keeps packet reads scoped to their workspace", () => {
    const baseline = seedBaseline(sqlite, { workspaceId: "w1" });
    const packet = createPacket(sqlite, {
      workspaceId: baseline.workspaceId,
      opportunityId: baseline.opportunityId,
    });
    const other = seedSecondWorkspace(sqlite);
    expect(getPacket(sqlite, other.workspaceId, packet.id)).toBeNull();
    expect(() =>
      updatePacketSelection(sqlite, {
        workspaceId: other.workspaceId,
        packetId: packet.id,
        expectedVersion: packet.version,
        selectedEvidenceIds: [],
      }),
    ).toThrowError(PreparationError);
  });
});
