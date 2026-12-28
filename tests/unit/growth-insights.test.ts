import { describe, it, expect } from "vitest";
import { computeGrowthInsights, summarizeConfirmedOutcomes } from "@/modules/analytics";

describe("growth insights", () => {
  it("I33.1 - recurring skill", () => {
    const insights = computeGrowthInsights([{ type: "skill", key: "react" }], 2);
    expect(insights[0].kind).toBe("recurring_skill");
  });
  it("I33.2 - evidence gap", () => {
    expect(computeGrowthInsights([], 1)[0].kind).toBe("insufficient_data");
  });
  it("I33.3 - report by track and source", () => {
    const rows = summarizeConfirmedOutcomes([
      { track_type: "career", source: "job-board" },
      { track_type: "career", source: "job-board" },
      { track_type: "client", source: "linkedin" },
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0].count).toBe(2);
  });
});
