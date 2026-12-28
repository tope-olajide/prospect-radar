import { describe, it, expect } from "vitest";
import { uploadToBox } from "@/modules/documents/box";

describe("box upload", () => {
  it("I22.1 - upload approved", () => {
    const r = uploadToBox("doc.txt", "content", true);
    expect(r.fileId).toContain("box");
  });
  it("I22.2 - reject unapproved", () => {
    expect(() => uploadToBox("doc.txt", "content", false)).toThrow();
  });
});
