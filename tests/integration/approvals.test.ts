import { describe, it, expect } from "vitest";
import { createApproval, approve } from "@/modules/approvals";

describe("approvals", () => {
  it("I23.1 - hash payload", () => {
    const a = createApproval({ x: 1 }, "https://box.com");
    expect(a.approved).toBe(false);
    expect(approve(a, { x: 1 })).toBe(true);
    expect(a.approved).toBe(true);
  });
  it("I23.2 - invalidate changed", () => {
    const a = createApproval({ x: 1 }, "https://box.com");
    expect(approve(a, { x: 2 })).toBe(false);
  });
});
