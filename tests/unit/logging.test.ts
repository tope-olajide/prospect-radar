import { describe, it, expect } from "vitest";
import { redact, validateServerOnlyConfig } from "@/lib/logging";

describe("logging", () => {
  it("I34.1 - redacts credentials and private content", () => {
    const input = { username: "owner", password: "secret", nested: { token: "abc", note: "hello" } };
    const result = redact(input) as any;
    expect(result.password).toBe("[redacted]");
    expect(result.nested.token).toBe("[redacted]");
    expect(result.nested.note).toBe("hello");
  });

  it("I36.4 - rejects public exposure of secrets", () => {
    const violations = validateServerOnlyConfig({ NEXT_PUBLIC_API_KEY: "x", SAFE: "y" });
    expect(violations).toContain("NEXT_PUBLIC_API_KEY");
  });

  it("I36.5 - no violations for safe config", () => {
    const violations = validateServerOnlyConfig({ PORT: "3000", PROSPECT_RADAR_DATA_DIR: "/data" });
    expect(violations).toHaveLength(0);
  });
});
