import { describe, it, expect } from "vitest";
import { errorSummary, redact, validateServerOnlyConfig } from "@/lib/logging";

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

  it("limits unexpected error logs to a safe name and code", () => {
    const error = Object.assign(new Error("provider said token=secret-value"), {
      code: "BOX_RESTRICTED",
    });
    expect(errorSummary(error)).toEqual({ name: "Error", code: "BOX_RESTRICTED" });
    expect(
      errorSummary(Object.assign(new Error("bad"), { code: "token=secret-value" })),
    ).toEqual({ name: "Error" });
  });

  it("I36.5 - no violations for safe config", () => {
    const violations = validateServerOnlyConfig({ PORT: "3000", PROSPECT_RADAR_DATA_DIR: "/data" });
    expect(violations).toHaveLength(0);
  });
});
