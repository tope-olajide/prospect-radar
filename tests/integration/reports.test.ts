import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { getGrowthReport } from "@/modules/analytics";
import { recordOutcome } from "@/modules/outcomes";
import { seedOpportunity, seedWorkspace } from "./preparation-fixtures";

describe("growth reports", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-report-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
    seedWorkspace(sqlite, "w1");
  });
  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("shows an honest empty report without invented numbers", () => {
    const report = getGrowthReport(sqlite, "w1", {});
    expect(report.summary.hasEnoughData).toBe(false);
    expect(report.summary.confirmedOutcomes).toBe(0);
    expect(report.summary.income).toEqual([]);
    expect(report.skills).toEqual([]);
    expect(report.insights[0].kind).toBe("insufficient_data");
  });

  it("links repeated skills, excludes drafts, and keeps income by currency", () => {
    const first = seedOpportunity(sqlite, {
      workspaceId: "w1",
      title: "React lead",
      requirements: ["React", "TypeScript"],
    });
    seedOpportunity(sqlite, {
      workspaceId: "w1",
      title: "Design systems lead",
      requirements: ["React", "Figma"],
    });
    seedOpportunity(sqlite, {
      workspaceId: "w1",
      title: "Product platform lead",
      requirements: ["React", "TypeScript"],
    });
    const now = new Date().toISOString();
    sqlite
      .prepare(
        `INSERT INTO profile_facts
         (id, profile_id, type, key, value_json, source_type, confidence, status, checked_at)
         VALUES ('fact-1', 'profile-w1', 'skill', 'React', '"confirmed"', 'owner', 'high', 'confirmed', ?)`,
      )
      .run(now);
    recordOutcome(sqlite, {
      workspaceId: "w1",
      opportunityId: first,
      outcomeType: "won",
      details: "Signed statement of work",
      amountCents: 120000,
      currency: "NGN",
    });
    recordOutcome(sqlite, {
      workspaceId: "w1",
      opportunityId: first,
      outcomeType: "qualified",
    });
    sqlite
      .prepare(
        `INSERT INTO outcomes
         (id, workspace_id, opportunity_id, track_type, source, confirmed, recorded_at,
          outcome_type, details_json)
         VALUES ('draft-1', 'w1', ?, 'career', 'test', 1, ?, 'draft_upload', '{}')`,
      )
      .run(first, now);

    const report = getGrowthReport(sqlite, "w1", {});
    const react = report.skills.find((skill) => skill.skill === "React");
    expect(react?.count).toBe(3);
    expect(react?.evidenceGap).toBe(false);
    expect(react?.sampleSize).toBe(3);
    expect(report.summary.confirmedOutcomes).toBe(1);
    expect(report.summary.wins).toBe(1);
    expect(report.summary.qualified).toBe(1);
    expect(report.summary.income).toEqual([{ currency: "NGN", amountCents: 120000, count: 1 }]);
    expect(report.outcomes).toHaveLength(2);
    expect(report.outcomes[0].opportunityId).toBe(first);
    expect(report.sources[0].confirmedOutcomes).toBe(1);
    expect(report.tracks[0].trackType).toBe("career");
  });

  it("scopes to the requested track and excludes another workspace", () => {
    const career = seedOpportunity(sqlite, {
      workspaceId: "w1",
      type: "career",
      title: "Career role",
      requirements: ["React"],
    });
    seedOpportunity(sqlite, { workspaceId: "w1", type: "client", title: "Client project", requirements: ["React"] });
    seedWorkspace(sqlite, "w2");
    seedOpportunity(sqlite, { workspaceId: "w2", type: "career", title: "Other workspace role", requirements: ["React"] });
    recordOutcome(sqlite, { workspaceId: "w1", opportunityId: career, outcomeType: "confirmed" });
    const report = getGrowthReport(sqlite, "w1", { track: "career" });
    expect(report.summary.observedOpportunities).toBe(1);
    expect(report.summary.confirmedOutcomes).toBe(1);
    expect(report.skills).toEqual([]);
    expect(report.outcomes.every((outcome) => outcome.trackType === "career")).toBe(true);
  });
});
