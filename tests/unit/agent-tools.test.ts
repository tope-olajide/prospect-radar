import { describe, it, expect } from "vitest";
import { TOOL_SPECS, validateToolCall, validateToolOutput } from "@/agent/tools";

describe("agent tools", () => {
  it("I26.2 - validate inputs and outputs", () => {
    expect(validateToolCall(TOOL_SPECS[0], {})).toEqual([]);
    expect(validateToolCall(TOOL_SPECS.find((t) => t.name === "create_note")!, { text: "x" })).toContain("missing input: type");
    expect(validateToolOutput(TOOL_SPECS[0], {})).toContain("missing output: type");
  });
  it("I26.6 - permission policy", async () => {
    const { checkToolPermission } = await import("@/agent/policies");
    expect(checkToolPermission({ permission: "notes:write" }, ["notes:write"])).toBe(true);
    expect(checkToolPermission({ permission: "notes:write" }, [])).toBe(false);
  });
});
