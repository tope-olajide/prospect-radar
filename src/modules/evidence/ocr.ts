import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

export type OcrErrorCode = "OCR_UNAVAILABLE" | "OCR_FAILED" | "OCR_LIMIT" | "FILE_TOO_LARGE";

export class OcrError extends Error {
  constructor(
    readonly code: OcrErrorCode,
    message: string,
    readonly help?: string,
  ) {
    super(message);
    this.name = "OcrError";
  }
}

export interface OcrResult {
  text: string;
  pages: { page: number; text: string }[];
}

export interface OcrOptions {
  tempRoot?: string;
  maxPages?: number;
  maxExtractedChars?: number;
  timeoutMs?: number;
  runner?: (
    file: string,
    args: string[],
    options: { timeout: number; maxBuffer: number },
  ) => Promise<{ stdout: string; stderr: string }>;
}

const execFileAsync = promisify(execFile);

async function defaultRunner(
  file: string,
  args: string[],
  options: { timeout: number; maxBuffer: number },
): Promise<{ stdout: string; stderr: string }> {
  const result = await execFileAsync(file, args, {
    timeout: options.timeout,
    maxBuffer: options.maxBuffer,
    windowsHide: true,
  });
  return { stdout: String(result.stdout), stderr: String(result.stderr) };
}

function missingExecutable(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code?: unknown }).code === "ENOENT",
  );
}

function timedOut(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "killed" in error &&
      (error as { killed?: unknown }).killed === true,
  );
}

export async function runOcr(input: Buffer, options: OcrOptions = {}): Promise<OcrResult> {
  if (input.byteLength > 10 * 1024 * 1024) {
    throw new OcrError("FILE_TOO_LARGE", "This file is larger than the 10 MB indexing limit.");
  }
  const maxPages = options.maxPages ?? 25;
  const maxChars = options.maxExtractedChars ?? 2_000_000;
  const timeoutMs = options.timeoutMs ?? 20_000;
  const base = options.tempRoot ?? os.tmpdir();
  await fs.mkdir(base, { recursive: true });
  const workDir = await fs.mkdtemp(path.join(base, "ocr-"));
  const pdfPath = path.join(workDir, "input.pdf");
  const imagePrefix = path.join(workDir, "page");
  const runner = options.runner ?? defaultRunner;
  const pdftoppm = process.env.PR_PDFTOPPM_PATH || "pdftoppm";
  const tesseract = process.env.PR_TESSERACT_PATH || "tesseract";
  try {
    await fs.writeFile(pdfPath, input);
    try {
      await runner(pdftoppm, ["-png", "-r", "150", pdfPath, imagePrefix], {
        timeout: timeoutMs,
        maxBuffer: 2 * 1024 * 1024,
      });
    } catch (error) {
      if (missingExecutable(error)) {
        throw new OcrError(
          "OCR_UNAVAILABLE",
          "OCR needs Poppler on the server to render image-only PDFs.",
          "Install pdftoppm and Tesseract, or connect a newer Box version with selectable text.",
        );
      }
      if (timedOut(error)) throw new OcrError("OCR_FAILED", "OCR page rendering took too long.");
      throw new OcrError("OCR_FAILED", "The image-only PDF could not be rendered for OCR.");
    }
    const images = (await fs.readdir(workDir))
      .filter((name) => /^page-\d+\.png$/.test(name))
      .sort((a, b) => Number(a.match(/\d+/)?.[0] ?? 0) - Number(b.match(/\d+/)?.[0] ?? 0));
    if (images.length === 0) {
      throw new OcrError("OCR_FAILED", "The image-only PDF did not produce readable pages.");
    }
    if (images.length > maxPages) {
      throw new OcrError("OCR_LIMIT", `OCR supports at most ${maxPages} pages per file.`);
    }
    const pages: { page: number; text: string }[] = [];
    let total = 0;
    for (let index = 0; index < images.length; index += 1) {
      let stdout: string;
      try {
        const result = await runner(
          tesseract,
          [path.join(workDir, images[index]), "stdout", "--psm", "6"],
          { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 },
        );
        stdout = result.stdout;
      } catch (error) {
        if (missingExecutable(error)) {
          throw new OcrError(
            "OCR_UNAVAILABLE",
            "OCR needs the Tesseract executable on the server.",
            "Install Tesseract OCR and make it available on the server PATH.",
          );
        }
        if (timedOut(error)) throw new OcrError("OCR_FAILED", "OCR took too long on this PDF.");
        throw new OcrError("OCR_FAILED", `OCR failed on page ${index + 1}.`);
      }
      const text = stdout.replace(/\f/g, "").trim();
      total += text.length;
      if (total > maxChars) {
        throw new OcrError("OCR_LIMIT", "OCR extracted more text than can be indexed safely.");
      }
      pages.push({ page: index + 1, text });
    }
    return { text: pages.map((page) => page.text).join("\n\n"), pages };
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
