import { describe, it, expect } from "vitest";
import { failover, routeProvider, selectProvider } from "@/modules/discovery/router";

const base = [
  {
    name: "exa",
    operations: ["search"],
    verified: true,
    allowanceRemaining: 10,
    freeEligible: true,
    enabled: true,
    connectionState: "connected",
    priority: 1,
    estimatedCost: 1,
  },
  {
    name: "serp",
    operations: ["search"],
    verified: true,
    allowanceRemaining: 5,
    freeEligible: true,
    enabled: true,
    connectionState: "connected",
    priority: 2,
    estimatedCost: 1,
  },
];

describe("routing", () => {
  it("keeps the legacy operation selector and failover helper working", () => {
    expect(selectProvider(base, "search")?.name).toBe("exa");
    expect(failover(base, "search", ["exa"])?.name).toBe("serp");
    expect(selectProvider(base, "extract")).toBeNull();
  });

  it("ranks eligible providers by policy priority and expected cost", () => {
    const result = routeProvider({
      operation: "search",
      candidates: [
        { ...base[0], priority: 5 },
        { ...base[1], priority: 1, estimatedCost: 2 },
      ],
    });
    expect(result.selected?.name).toBe("serp");
    expect(result.reason).toContain("Selected serp");
  });

  it("prefers fresh cached results without consuming allowance", () => {
    const result = routeProvider({
      operation: "search",
      candidates: [{ ...base[0], cacheFresh: true, allowanceRemaining: 0 }],
    });
    expect(result.selected?.name).toBe("exa");
    expect(result.cacheHit).toBe(true);
    expect(result.reason).toContain("Fresh cached");
  });

  it("filters disabled, unverified, unsupported, expired and over-budget candidates", () => {
    const now = new Date("2026-02-01T00:00:00.000Z");
    const result = routeProvider({
      operation: "search",
      now,
      candidates: [
        { ...base[0], name: "disabled", enabled: false },
        { ...base[0], name: "unverified", verified: false },
        { ...base[0], name: "extract-only", operations: ["extract"] },
        { ...base[0], name: "expired", expiresAt: "2026-01-31T23:59:59.000Z" },
        { ...base[0], name: "expensive", estimatedCost: 3, allowanceRemaining: 2 },
      ],
    });
    expect(result.selected).toBeNull();
    expect(result.skipped.map((item) => item.name)).toEqual(
      expect.arrayContaining(["disabled", "unverified", "extract-only", "expired", "expensive"]),
    );
  });

  it("uses the next eligible provider after a 429 retry guidance excludes the first, but refuses denied source access", () => {
    const fallback = routeProvider({
      operation: "search",
      candidates: base,
      exclude: ["exa"],
    });
    expect(fallback.selected?.name).toBe("serp");
    expect(fallback.skipped).toContainEqual({
      name: "exa",
      reason: "Provider already tried for this operation",
    });

    const denied = routeProvider({
      operation: "search",
      candidates: base,
      sourceUrl: "https://blocked.example/article",
      deniedHosts: ["blocked.example"],
    });
    expect(denied.selected).toBeNull();
    expect(denied.skipped.every((item) => item.reason === "Source access was denied through this route")).toBe(true);
  });
});
