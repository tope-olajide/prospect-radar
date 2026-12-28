import { describe, it, expect } from "vitest";
import { runOcr } from "@/modules/evidence/ocr";

describe("ocr", () => {
  it("I05.3 - image PDF OCR fallback", async () => {
    const result = await runOcr(Buffer.from("pdf"));
    expect(result).toHaveProperty("error");
  });
  it("I05.5 - continue after parser failure", async () => {
    const result = await runOcr(Buffer.from("pdf"));
    expect(result.text).toBe("");
  });
});
