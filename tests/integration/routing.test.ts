import { describe, it, expect } from "vitest";
import { selectProvider, failover } from "@/modules/discovery/router";

describe("routing", () => {
  const base = [
    { name: "exa", operations: ["search"], verified: true, allowanceRemaining: 10, freeEligible: true },
    { name: "serp", operations: ["search"], verified: true, allowanceRemaining: 5, freeEligible: true },
  ];
  it("selects by operation", () => {
    expect(selectProvider(base, "search")?.name).toBe("exa");
  });
  it("fails over", () => {
    expect(failover(base, "search", ["exa"])?.name).toBe("serp");
  });
  it("respects retry guidance (returns null when none)", () => {
    expect(selectProvider(base, "extract")).toBeNull();
  });
  it("prohibits access-denial bypass (unverified excluded)", () => {
    const c = [{ name: "x", operations: ["search"], verified: false, allowanceRemaining: 10, freeEligible: true }];
    expect(selectProvider(c, "search")).toBeNull();
  });
});
