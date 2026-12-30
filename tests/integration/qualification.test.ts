import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import {
  assessCareerOpportunity,
  assessClientOpportunity,
  assessProjectOpportunity,
  calculateTrackScore,
  persistAssessment,
  validateWeights,
} from "@/modules/qualification";
import { upsertOpportunity } from "@/modules/opportunities";

describe("track qualification", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-qual-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
    sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run("w1", "Workspace", new Date().toISOString());
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("validates nonnegative weights and permits an all-zero weight set", () => {
    expect(validateWeights({ skills: 0.6, role: 0.4 })).toEqual([]);
    expect(validateWeights({ skills: -0.1 })).not.toEqual([]);
    expect(validateWeights({ skills: 2 })).not.toEqual([]);
    expect(validateWeights({ skills: 0 })).toEqual([]);
  });

  it("reports coverage separately and leaves unknown dimensions out of the score", () => {
    const result = calculateTrackScore([
      { name: "fit", weight: 0.5, score: 0.8 },
      { name: "scope", weight: 0.5, score: null },
    ]);
    expect(result.score).toBe(40);
    expect(result.coverage).toBe(0.5);
    expect(result.unknowns).toEqual(["scope"]);
    expect(result.priority).toBe("Low");
  });

  it("handles zero total weight without inventing a score", () => {
    const result = calculateTrackScore([
      { name: "fit", weight: 0, score: 1 },
      { name: "scope", weight: 0, score: null },
    ]);
    expect(result.score).toBe(0);
    expect(result.coverage).toBe(0);
    expect(result.dimensions[0].weightedContribution).toBe(0);
  });

  it("lets a known mandatory failure override a high weighted fit", () => {
    const result = calculateTrackScore([
      {
        name: "availability",
        weight: 0,
        mandatory: true,
        mandatoryStatus: "fail",
        score: null,
      },
      { name: "fit", weight: 1, score: 1 },
    ]);
    expect(result.score).toBe(100);
    expect(result.coverage).toBe(1);
    expect(result.disqualified).toBe(true);
    expect(result.priority).toBe("Disqualified");
  });

  it("scores each track with its own dimensions and explicit unknowns", () => {
    const career = assessCareerOpportunity({
      title: "Platform Engineer",
      description: "TypeScript and Rust. Remote.",
      location: "Lagos",
      workMode: "remote",
      availability: "open",
      compensation: null,
      publishedAt: null,
      preferences: {
        skills: ["TypeScript", "Rust"],
        roles: ["Platform Engineer"],
        locations: ["Lagos"],
        workModes: ["remote"],
      },
    });
    const client = assessClientOpportunity({
      title: "Brand design contact",
      description: "The company is hiring a designer.",
      organization: "Example",
      location: "Lagos",
      availability: "open",
      signalKind: "inferred_need",
      contact: null,
      publishedAt: null,
      preferences: {
        targetIndustries: ["Technology"],
        services: ["Brand design"],
        geography: ["Lagos"],
      },
    });
    const project = assessProjectOpportunity({
      title: "Brand identity project",
      description: "Published deliverables include an identity system.",
      location: "Lagos",
      availability: "open",
      compensation: { kind: "published", amount: 5000 },
      deadlineAt: "2026-12-01T00:00:00.000Z",
      eligibility: { text: "Registered studios are eligible." },
      deliverables: ["identity system"],
      publishedAt: null,
      preferences: { projectTypes: ["Brand identity"], budgetMin: 1000 },
      now: new Date("2026-02-01T00:00:00.000Z"),
    });
    expect(career.dimensions.some((dimension) => dimension.name === "skills")).toBe(true);
    expect(client.dimensions.some((dimension) => dimension.name === "signalStrength")).toBe(true);
    expect(client.dimensions.find((dimension) => dimension.name === "signalStrength")?.score).toBe(0.5);
    expect(project.dimensions.some((dimension) => dimension.name === "commercialFit")).toBe(true);
    expect(project.dimensions.find((dimension) => dimension.name === "commercialFit")?.score).toBe(1);
    expect(project.dimensions.some((dimension) => dimension.score === null)).toBe(true);
  });

  it("persists a separate assessment for each track without overwriting the other", () => {
    const opportunity = upsertOpportunity(sqlite, "w1", {
      provider: "tavily",
      trackType: "career",
      sourceUrl: "https://example.org/overlap",
      title: "Overlapping opportunity",
      excerpt: "An original source excerpt.",
      observedAt: "2026-02-01T00:00:00.000Z",
      availability: "open",
    });
    const career = calculateTrackScore([{ name: "fit", weight: 1, score: 0.8 }]);
    const client = calculateTrackScore([{ name: "fit", weight: 1, score: 0.2 }]);
    persistAssessment(sqlite, {
      workspaceId: "w1",
      opportunityId: opportunity.id,
      trackId: "p1:career",
      result: career,
    });
    persistAssessment(sqlite, {
      workspaceId: "w1",
      opportunityId: opportunity.id,
      trackId: "p1:client",
      result: client,
    });
    const rows = sqlite
      .prepare(
        `SELECT track_id, score, assessment_json FROM opportunity_tracks
         WHERE workspace_id = ? AND opportunity_id = ? ORDER BY track_id`,
      )
      .all("w1", opportunity.id) as Array<{ track_id: string; score: number; assessment_json: string }>;
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.track_id === "p1:career")?.score).toBe(80);
    expect(rows.find((row) => row.track_id === "p1:client")?.score).toBe(20);
    expect(JSON.parse(rows[0].assessment_json)).toMatchObject({ score: 80 });
  });
});
