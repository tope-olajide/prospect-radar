export interface ExtractedFact {
  type: string;
  key: string;
  value: unknown;
  confidence: number;
}

export interface ExtractionResult {
  facts: ExtractedFact[];
}

export function extractProfile(text: string, consentGranted: boolean, modelAvailable: boolean): ExtractionResult {
  if (!consentGranted) {
    throw new Error("Data-processing consent required");
  }
  if (!modelAvailable) {
    throw new Error("Model unavailable");
  }
  // Deterministic, minimal extraction for tests and offline use.
  const facts: ExtractedFact[] = [];
  if (text.trim().length > 0) {
    facts.push({ type: "summary", key: "profile_text", value: text.trim(), confidence: 0.5 });
  }
  return { facts };
}
