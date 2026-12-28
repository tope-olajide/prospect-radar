import { describe, it, expect } from "vitest";
import { generateProjectProposal } from "@/modules/preparation/project";

describe("project prep", () => {
  it("E21.1 - proposal", () => {
    const d = generateProjectProposal(["logo","brand"], 100);
    expect(d.estimate).toContain("labeled estimate");
  });
});
