import { describe, it, expect } from "vitest";
import { separateShareable } from "@/modules/exports";

describe("exports", () => {
  it("I34.3 - redact and separate", () => {
    const local = { total: 3, note: "password=abc" };
    const { shareable, local: l } = separateShareable(local);
    expect(shareable).not.toEqual(local);
    expect(JSON.stringify(shareable)).toContain("[redacted]");
    expect(l).toEqual(local);
  });
});
