export interface OcrResult {
  text: string;
  pages: number;
  error?: string;
}

export async function runOcr(_input: Buffer): Promise<OcrResult> {
  // Bounded OCR fallback. Real implementation shells out to pdftoppm + tesseract.
  // In test/offline environments we return an actionable error instead of blocking.
  return { text: "", pages: 0, error: "OCR engine not available" };
}
