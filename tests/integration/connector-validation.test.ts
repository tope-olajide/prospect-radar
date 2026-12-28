import { describe, it, expect } from "vitest";
import { validateConnectorReadiness } from "@/integrations/validation";

describe("connector validation", () => {
  it("I51.1 - readiness", () => {
    const checks = validateConnectorReadiness([
      { provider: "exa", verified: false },
      { provider: "serp", verified: true },
    ]);
    expect(checks[0].verified).toBe(false);
    expect(checks[1].verified).toBe(true);
  });
});
