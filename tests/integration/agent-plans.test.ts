import { describe, it, expect } from "vitest";
import { buildPlan, validatePlan } from "@/agent/planner";

describe("agent plans", () => {
  it("builds a reviewable read-only plan from active tracks", () => {
    const plan = buildPlan("review the pipeline", ["career", "client"]);
    expect(plan.requiresApproval).toBe(true);
    expect(plan.steps.map((step) => step.tool)).toEqual([
      "list_tracks",
      "get_profile",
      "list_opportunities",
    ]);
    expect(plan.purpose).toContain("career, client");
  });

  it("rejects unknown tools, invalid arguments, and unauthorized tools", () => {
    const unknown = validatePlan({
      purpose: "bad",
      requiresApproval: true,
      steps: [{ tool: "send_email", args: {} }],
    });
    expect(unknown.ok).toBe(false);

    const invalid = validatePlan({
      purpose: "bad",
      requiresApproval: true,
      steps: [{ tool: "record_note", args: { opportunityId: 1 } }],
    });
    expect(invalid.ok).toBe(false);

    const unauthorized = validatePlan(
      {
        purpose: "bad",
        requiresApproval: true,
        steps: [{ tool: "record_note", args: { opportunityId: "a", text: "x" } }],
      },
      ["profile:read"],
    );
    expect(unauthorized.ok).toBe(false);
    if (!unauthorized.ok) expect(unauthorized.code).toBe("UNAUTHORIZED_TOOL");
  });
});
