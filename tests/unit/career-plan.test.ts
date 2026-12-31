import { describe, it, expect } from "vitest";
import { buildSearchPlan } from "@/modules/discovery/planner";

describe("career plan", () => {
  it("I08.1 - build queries from facts and preferences", () => {
    const plans = buildSearchPlan([{ type: "career", preferencesJson: JSON.stringify({ keywords: ["react"] }) }]);
    expect(plans[0].queries).toEqual(["react"]);
  });
  it("I08.2 - builds queries from stage career targetRoles and location", () => {
    const plans = buildSearchPlan([
      {
        type: "career",
        preferencesJson: JSON.stringify({
          targetRoles: ["product engineer"],
          location: "London",
          workMode: "remote",
        }),
      },
    ]);
    expect(plans[0].queries).toEqual(["product engineer London"]);
  });
  it("E14.1 placeholder", () => {
    expect(buildSearchPlan([])).toEqual([]);
  });
});
