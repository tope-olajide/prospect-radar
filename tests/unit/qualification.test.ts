import { describe, it, expect } from "vitest";
import {
  assessCareerOpportunity,
  calculateTrackScore,
  validateWeights,
} from "@/modules/qualification";

describe("qualification", () => {
  it("scores weighted known dimensions without letting unknown weight inflate the score", () => {
    const result = calculateTrackScore([
      { name: "skills", weight: 0.5, score: 0.8 },
      { name: "experience", weight: 0.5, score: null },
    ]);
    expect(result.score).toBeCloseTo(40);
    expect(result.coverage).toBeCloseTo(0.5);
    expect(result.unknowns).toContain("experience");
    expect(result.priority).toBe("Low");
  });

  it("marks a failed mandatory requirement as Disqualified regardless of fit", () => {
    const result = calculateTrackScore([
      { name: "availability", weight: 0, score: null, mandatory: true, mandatoryStatus: "fail" },
      { name: "skills", weight: 1, score: 1 },
    ]);
    expect(result.priority).toBe("Disqualified");
    expect(result.explanation).toContain("Mandatory requirement not met");
  });

  it("keeps an unknown mandatory requirement in Review", () => {
    const result = calculateTrackScore([
      { name: "availability", weight: 0, score: null, mandatory: true, mandatoryStatus: "unknown" },
      { name: "skills", weight: 1, score: 1 },
    ]);
    expect(result.priority).toBe("Review");
    expect(result.explanation).toContain("Mandatory requirement not verified");
  });

  it("requires both high score and high coverage for High priority", () => {
    const result = calculateTrackScore([
      { name: "a", weight: 0.5, score: 1 },
      { name: "b", weight: 0.3, score: 1 },
      { name: "c", weight: 0.2, score: null },
      { name: "eligibility", weight: 0, score: null, mandatory: true, mandatoryStatus: "pass" },
    ]);
    expect(result.score).toBe(80);
    expect(result.coverage).toBe(0.8);
    expect(result.priority).toBe("High");
  });

  it("keeps mandatory eligibility separate from weighted fit", () => {
    const result = assessCareerOpportunity({
      title: "Platform Engineer",
      description: "Remote platform work with TypeScript.",
      location: "Remote",
      workMode: "remote",
      availability: "open",
      publishedAt: new Date().toISOString(),
      preferences: {
        roles: ["platform engineer"],
        skills: ["typescript", "kubernetes"],
        locations: ["remote"],
        workModes: ["onsite"],
      },
    });
    expect(result.priority).toBe("Disqualified");
    expect(result.dimensions.find((dimension) => dimension.name === "workMode")?.mandatoryStatus).toBe("fail");
    expect(result.score).toBeGreaterThan(0);
  });

  it("does not invent compensation or freshness when the source lacks them", () => {
    const result = assessCareerOpportunity({
      title: "Engineer",
      description: "Build things.",
      location: null,
      workMode: null,
      availability: "unknown",
      publishedAt: null,
      preferences: { minimumCompensation: 100, maxAgeDays: 30 },
    });
    expect(result.unknowns).toContain("compensation");
    expect(result.unknowns).toContain("freshness");
  });

  it("applies an owner correction and preserves the unknown classification", () => {
    const input = {
      title: "Engineer",
      description: "Build things.",
      location: null,
      workMode: null,
      availability: "unknown" as const,
      publishedAt: null,
      preferences: { minimumCompensation: 100, maxAgeDays: 30 },
    };
    const before = assessCareerOpportunity(input);
    const corrected = assessCareerOpportunity({ ...input, corrections: { compensation: 1 } });
    expect(before.unknowns).toContain("compensation");
    expect(corrected.unknowns).not.toContain("compensation");
    expect(corrected.score).toBeGreaterThan(before.score);
    expect(
      corrected.dimensions.find((dimension) => dimension.name === "compensation")?.explanation,
    ).toContain("Owner-corrected");
  });

  it("validates scoring weights", () => {
    expect(validateWeights({ a: 0.5, b: 0.5 })).toEqual([]);
    expect(validateWeights({ a: 0.5, b: 0.4 })).toContain("Weights must add up to 1");
    expect(validateWeights({ a: -1 })).not.toEqual([]);
  });
});
