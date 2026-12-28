import { describe, it, expect } from "vitest";
import { buildPlan } from "@/agent/planner";

describe("agent plans", () => {
  it("I26.1 - plan from request", () => {
    const plan = buildPlan("create a note about react", ["career"]);
    expect(plan.steps[0].tool).toBe("create_note");
  });
  it("E32.5", () => {
    expect(buildPlan("hello", []).steps).toHaveLength(0);
  });
});
