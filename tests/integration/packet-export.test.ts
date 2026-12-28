import { describe, it, expect } from "vitest";
import { uploadToBox } from "@/modules/documents/box";

describe("packet export", () => {
  it("E44.4 - save packet", () => {
    const r = uploadToBox("packet.pdf", "content", true);
    expect(r.version).toBe("v1");
  });
});
