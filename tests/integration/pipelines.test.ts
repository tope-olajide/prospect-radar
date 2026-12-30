import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import {
  TRACK_STAGES,
  allowedNextStages,
  ensurePipeline,
  getPipeline,
  requiresConfirmation,
  transitionStage,
  type TrackType,
} from "@/modules/pipelines";
import { seedBaseline } from "./preparation-fixtures";

describe("track-specific pipelines", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-pipe-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("allows every transition in each track graph and requires real confirmation only for applied, contacted, and submitted", () => {
    let index = 0;
    for (const track of Object.keys(TRACK_STAGES) as TrackType[]) {
      for (const from of TRACK_STAGES[track]) {
        for (const to of allowedNextStages(track, from)) {
          index += 1;
          const seed = seedBaseline(sqlite, { workspaceId: `transition-${index}`, type: track });
          const initial = ensurePipeline(sqlite, seed.workspaceId, seed.opportunityId);
          sqlite
            .prepare("UPDATE pipelines SET stage = ? WHERE id = ? AND workspace_id = ?")
            .run(from, initial.id, seed.workspaceId);
          const current = getPipeline(sqlite, seed.workspaceId, initial.id)!;
          const needsConfirmation = requiresConfirmation(track, to);
          const moved = transitionStage(sqlite, {
            workspaceId: seed.workspaceId,
            opportunityId: seed.opportunityId,
            trackType: track,
            expectedVersion: current.version,
            toStage: to,
            confirmation: needsConfirmation
              ? { confirmedAt: new Date(Date.now() - 1_000).toISOString(), source: "test evidence" }
              : null,
          });
          expect(moved.stage).toBe(to);
          expect(moved.version).toBe(current.version + 1);
          const count = sqlite
            .prepare("SELECT COUNT(*) AS count FROM activities WHERE opportunity_id = ? AND type = 'stage_changed'")
            .get(seed.opportunityId) as { count: number };
          expect(count.count).toBe(1);
          const confirmations = sqlite
            .prepare("SELECT COUNT(*) AS count FROM stage_confirmations WHERE opportunity_id = ?")
            .get(seed.opportunityId) as { count: number };
          expect(confirmations.count).toBe(needsConfirmation ? 1 : 0);
        }
      }
    }
  });

  it("refuses a confirmation-requiring transition without time and source and writes no activity", () => {
    const seed = seedBaseline(sqlite, { workspaceId: "w1", type: "career" });
    const pipeline = ensurePipeline(sqlite, seed.workspaceId, seed.opportunityId);
    sqlite
      .prepare("UPDATE pipelines SET stage = 'ready_for_review' WHERE id = ?")
      .run(pipeline.id);
    const current = getPipeline(sqlite, seed.workspaceId, pipeline.id)!;
    expect(() =>
      transitionStage(sqlite, {
        workspaceId: seed.workspaceId,
        opportunityId: seed.opportunityId,
        trackType: "career",
        expectedVersion: current.version,
        toStage: "applied",
      }),
    ).toThrowError(expect.objectContaining({ code: "CONFIRMATION_REQUIRED" }));
    expect(getPipeline(sqlite, seed.workspaceId, pipeline.id)?.stage).toBe("ready_for_review");
    expect(
      (sqlite.prepare("SELECT COUNT(*) AS count FROM activities WHERE opportunity_id = ?").get(seed.opportunityId) as { count: number }).count,
    ).toBe(0);
  });

  it("rejects forbidden, cross-track, and stale transitions without writing activity", () => {
    const seed = seedBaseline(sqlite, { workspaceId: "w1", type: "career" });
    const pipeline = ensurePipeline(sqlite, seed.workspaceId, seed.opportunityId);
    expect(() =>
      transitionStage(sqlite, {
        workspaceId: seed.workspaceId,
        opportunityId: seed.opportunityId,
        trackType: "career",
        expectedVersion: pipeline.version,
        toStage: "won",
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_STAGE" }));
    expect(() =>
      transitionStage(sqlite, {
        workspaceId: seed.workspaceId,
        opportunityId: seed.opportunityId,
        trackType: "client",
        expectedVersion: pipeline.version,
        toStage: "researched",
      }),
    ).toThrowError(expect.objectContaining({ code: "TRACK_MISMATCH" }));
    transitionStage(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
      trackType: "career",
      expectedVersion: pipeline.version,
      toStage: "shortlisted",
    });
    expect(() =>
      transitionStage(sqlite, {
        workspaceId: seed.workspaceId,
        opportunityId: seed.opportunityId,
        trackType: "career",
        expectedVersion: pipeline.version,
        toStage: "withdrawn",
      }),
    ).toThrowError(expect.objectContaining({ code: "PIPELINE_CONFLICT" }));
    const count = sqlite
      .prepare("SELECT COUNT(*) AS count FROM activities WHERE opportunity_id = ? AND type = 'stage_changed'")
      .get(seed.opportunityId) as { count: number };
    expect(count.count).toBe(1);
  });

  it("keeps moving one opportunity from touching another or crossing a workspace", () => {
    const first = seedBaseline(sqlite, { workspaceId: "w1", type: "career" });
    const second = seedBaseline(sqlite, { workspaceId: "w2", type: "career" });
    const firstPipeline = ensurePipeline(sqlite, first.workspaceId, first.opportunityId);
    const secondPipeline = ensurePipeline(sqlite, second.workspaceId, second.opportunityId);
    transitionStage(sqlite, {
      workspaceId: first.workspaceId,
      opportunityId: first.opportunityId,
      trackType: "career",
      expectedVersion: firstPipeline.version,
      toStage: "shortlisted",
    });
    expect(getPipeline(sqlite, second.workspaceId, secondPipeline.id)?.stage).toBe("discovered");
    expect(() =>
      transitionStage(sqlite, {
        workspaceId: second.workspaceId,
        opportunityId: first.opportunityId,
        trackType: "career",
        expectedVersion: 1,
        toStage: "shortlisted",
      }),
    ).toThrowError(expect.objectContaining({ code: "OPPORTUNITY_NOT_FOUND" }));
  });
});
