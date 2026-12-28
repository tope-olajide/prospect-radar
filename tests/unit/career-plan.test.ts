import { describe, it, expect } from "vitest";
import { buildSearchPlan } from "@/modules/discovery/planner";

describe("career plan", () => {
  it("I08.1 - build queries from facts and preferences", () => {
    const plans = buildSearchPlan([{ type: "career", preferencesJson: JSON.stringify({ keywords: ["react"] }) }]);
    expect(plans[0].queries).toEqual(["react"]);
  });
  it("E14.1 placeholder", () => {
    expect(buildSearchPlan([])).toEqual([]);
  });
});
