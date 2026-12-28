import { describe, it, expect } from "vitest";
import { classifySignal } from "@/modules/sources";

describe("business signals", () => {
  it("I09.1 - original announcement", () => {
    const s = classifySignal("https://example.com/news", "We are hiring engineers");
    expect(s.type).toBe("announcement");
  });
  it("I09.3 - inferred need", () => {
    const s = classifySignal("https://example.com", "We are hiring");
    expect(s.inferredNeed).toBe(true);
  });
  it("I09.4 - procurement", () => {
    const s = classifySignal("https://example.com/rfp", "RFP for design");
    expect(s.type).toBe("procurement");
  });
});
