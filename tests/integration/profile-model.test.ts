import { describe, it, expect } from "vitest";
import { extractProfile } from "@/integrations/gemini";

describe("profile model", () => {
  it("I02.1 - propose structured profile", () => {
    const result = extractProfile("Experienced engineer", true, true);
    expect(result.facts.length).toBeGreaterThan(0);
  });
  it("I02.5 - manual entry on model failure", () => {
    expect(() => extractProfile("text", true, false)).toThrow();
  });
});
