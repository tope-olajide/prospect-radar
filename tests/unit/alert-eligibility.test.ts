import { describe, it, expect } from "vitest";
import { isEligible } from "@/modules/notifications/eligibility";

describe("alert eligibility", () => {
  it("I29.1", () => {
    expect(isEligible({ trackActive: true, fitScore: 0.8, excluded: false, available: true, consent: true, suppressed: false })).toBe(true);
  });
  it("I29.2", () => {
    expect(isEligible({ trackActive: false, fitScore: 0.8, excluded: false, available: true, consent: true, suppressed: false })).toBe(false);
  });
});
