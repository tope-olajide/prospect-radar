import { describe, expect, it } from "vitest";
import { matchLabel, scoreOpportunityMatch } from "@/modules/discovery/scoring";

describe("scoreOpportunityMatch", () => {
  it("scores title matches higher than description-only matches", () => {
    const queries = ["senior product designer", "remote design"];
    const title = scoreOpportunityMatch(
      { title: "Senior Product Designer", description: null },
      queries,
    );
    const description = scoreOpportunityMatch(
      {
        title: "Design team news",
        description: "We are hiring a senior product designer, remote design role.",
      },
      queries,
    );
    expect(title.score).toBeGreaterThan(description.score);
    expect(title.explanation).toContain("keyword screen");
    expect(title.explanation).toContain("not a prediction");
  });

  it("does not call an unmatched result a strong match", () => {
    const result = scoreOpportunityMatch(
      { title: "Warehouse shift lead", description: "Evening work in Leeds" },
      ["senior product designer"],
    );
    expect(result.potentialFit).toBe(false);
    expect(result.score).toBeLessThan(45);
    expect(matchLabel(result.score)).toBe("Weak match");
  });

  it("is unscored when no search terms are available", () => {
    const result = scoreOpportunityMatch({ title: "Anything", description: null }, []);
    expect(result.score).toBe(0);
    expect(result.potentialFit).toBe(false);
    expect(matchLabel(null)).toBe("Not scored");
  });
});
