import { describe, it, expect } from "vitest";
import { traceClaims, flagChangedFiles } from "@/modules/evidence/lineage";

describe("lineage", () => {
  it("I43.1 - link explanations", () => {
    const r = traceClaims([{ claim: "c1", evidenceItemId: "e1", boxVersion: "v1" }]);
    expect(r.complete).toBe(true);
  });
  it("I43.2 - flag changed files", () => {
    expect(flagChangedFiles(["doc.pdf"], ["draft-doc.pdf"])).toEqual(["draft-doc.pdf"]);
  });
});
