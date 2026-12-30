import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { OcrError, runOcr } from "@/modules/evidence/ocr";

const tempRoots: string[] = [];

async function tempRoot(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pr-ocr-test-"));
  tempRoots.push(dir);
  return dir;
}

function missingExecutable(): Error {
  return Object.assign(new Error("not found"), { code: "ENOENT" });
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe("image-only PDF OCR", () => {
  it("runs an injected renderer and recognizer and cleans its temporary files", async () => {
    const root = await tempRoot();
    const result = await runOcr(Buffer.from("image-only-pdf"), {
      tempRoot: root,
      runner: async (file, args) => {
        if (file.includes("pdftoppm")) {
          const prefix = args[args.length - 1];
          await fs.writeFile(`${prefix}-1.png`, Buffer.from("fake image 1"));
          await fs.writeFile(`${prefix}-2.png`, Buffer.from("fake image 2"));
          return { stdout: "", stderr: "" };
        }
        return { stdout: "Recognized page text\f", stderr: "" };
      },
    });
    expect(result.text).toContain("Recognized page text");
    expect(result.pages).toHaveLength(2);
    expect(result.pages[0]).toEqual({ page: 1, text: "Recognized page text" });
    expect(await fs.readdir(root)).toEqual([]);
  });

  it("returns an actionable unavailable state when Poppler is missing", async () => {
    const root = await tempRoot();
    await expect(
      runOcr(Buffer.from("image-only-pdf"), {
        tempRoot: root,
        runner: async () => {
          throw missingExecutable();
        },
      }),
    ).rejects.toMatchObject({
      code: "OCR_UNAVAILABLE",
      help: expect.stringContaining("pdftoppm"),
    });
    expect(await fs.readdir(root)).toEqual([]);
  });

  it("returns an actionable unavailable state when Tesseract is missing", async () => {
    const root = await tempRoot();
    await expect(
      runOcr(Buffer.from("image-only-pdf"), {
        tempRoot: root,
        runner: async (file, args) => {
          if (file.includes("pdftoppm")) {
            await fs.writeFile(`${args[args.length - 1]}-1.png`, Buffer.from("fake"));
            return { stdout: "", stderr: "" };
          }
          throw missingExecutable();
        },
      }),
    ).rejects.toMatchObject({
      code: "OCR_UNAVAILABLE",
      help: expect.stringContaining("Tesseract"),
    });
  });

  it("limits page count and removes all temporary files after a failure", async () => {
    const root = await tempRoot();
    await expect(
      runOcr(Buffer.from("image-only-pdf"), {
        tempRoot: root,
        maxPages: 1,
        runner: async (file, args) => {
          if (file.includes("pdftoppm")) {
            for (const page of [1, 2]) {
              await fs.writeFile(`${args[args.length - 1]}-${page}.png`, Buffer.from("fake"));
            }
          }
          return { stdout: "", stderr: "" };
        },
      }),
    ).rejects.toMatchObject({ code: "OCR_LIMIT" });
    expect(await fs.readdir(root)).toEqual([]);
  });

  it("rejects an oversized input before starting external tools", async () => {
    let ran = false;
    await expect(
      runOcr(Buffer.alloc(10 * 1024 * 1024 + 1), {
        runner: async () => {
          ran = true;
          return { stdout: "", stderr: "" };
        },
      }),
    ).rejects.toBeInstanceOf(OcrError);
    expect(ran).toBe(false);
  });
});
