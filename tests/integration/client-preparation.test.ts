import { describe, it, expect } from "vitest";
import { generateClientPrep } from "@/modules/preparation/client";

describe("client prep", () => {
  it("E20.1 - brief", () => {
    const d = generateClientPrep(["design"], "Acme");
    expect(d.brief).toContain("Acme");
  });
});
