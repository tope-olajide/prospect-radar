import { describe, it, expect } from "vitest";
import { calculateTrackScore } from "@/modules/qualification";

describe("qualification", () => {
  it("I13.1 - weighted dimensions", () => {
    const res = calculateTrackScore([
      { name: "skills", weight: 0.5, score: 0.8 },
      { name: "experience", weight: 0.5, score: 0.6 },
    ]);
    expect(res.score).toBeCloseTo(0.7);
    expect(res.unknowns).toHaveLength(0);
  });
  it("I13.2 - unknowns", () => {
    const res = calculateTrackScore([{ name: "budget", weight: 1, score: null }]);
    expect(res.unknowns).toContain("budget");
  });
});
