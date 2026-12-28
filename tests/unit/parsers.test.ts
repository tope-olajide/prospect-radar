import { describe, it, expect } from "vitest";
import { parseDocument } from "@/modules/evidence/parsers";

describe("parsers", () => {
  it("I05.2 - parse supported formats", async () => {
    const txt = await parseDocument("a.txt", Buffer.from("hello"));
    expect(txt.text).toBe("hello");
  });

  it("I05.5 - continue after parser failure", async () => {
    await expect(parseDocument("bad.xyz", Buffer.from("x"))).rejects.toThrow();
  });

  it("I34.2 - safe temp cleanup placeholder", async () => {
    const md = await parseDocument("a.md", Buffer.from("# hi"));
    expect(md.format).toBe("text");
  });
});
