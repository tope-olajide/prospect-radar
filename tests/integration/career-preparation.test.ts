import { describe, it, expect } from "vitest";
import { generateCareerDoc } from "@/modules/preparation/career";

describe("career prep", () => {
  it("E19.1 - tailored resume", () => {
    const d = generateCareerDoc(["React","Node"], "opp1");
    expect(d.title).toContain("Resume");
    expect(d.warnings).toHaveLength(0);
  });
  it("E19.2 - missing evidence warning", () => {
    const d = generateCareerDoc([], "opp1");
    expect(d.warnings.length).toBeGreaterThan(0);
  });
});
