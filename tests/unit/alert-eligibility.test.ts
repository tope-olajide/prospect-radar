import { describe, it, expect } from "vitest";
import { isEligible } from "@/modules/notifications/eligibility";

describe("alert eligibility", () => {
  it("I29.1 accepts an eligible candidate", () => {
    expect(isEligible({ eligible: true })).toBe(true);
  });
  it("I29.2 rejects an ineligible candidate", () => {
    expect(isEligible({ eligible: false })).toBe(false);
  });
});
