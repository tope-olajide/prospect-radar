export interface ExtractedProjectDetails {
  deliverables: string[];
  eligibility: { text: string; sourceUrl: string; observedAt: string; kind: "published" } | Record<string, never>;
  submissionRules: string | null;
  deadlineAt: string | null;
  deadlineProvenance: { text: string; sourceUrl: string; observedAt: string } | null;
  budgetProvenance: {
    text: string;
    amount: number | null;
    currency: string | null;
    kind: "published" | "estimated";
    sourceUrl: string;
    observedAt: string;
  } | null;
}

function publishedDate(line: string): string | null {
  const candidates = [
    line.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/)?.[0],
    line.match(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+20\d{2}\b/i)?.[0],
    line.match(/\b\d{1,2}\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+20\d{2}\b/i)?.[0],
  ].filter((value): value is string => Boolean(value));
  for (const candidate of candidates) {
    const timestamp = Date.parse(candidate);
    if (!Number.isNaN(timestamp)) return new Date(timestamp).toISOString();
  }
  return null;
}

function sentences(text: string): string[] {
  return text
    .replace(/\r/g, "\n")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((value) => value.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter((value) => value.length > 0 && value.length < 600);
}

export function extractProjectDetails(
  text: string,
  sourceUrl: string,
  observedAt: string,
): ExtractedProjectDetails {
  const parts = sentences(text);
  const deliverables = parts
    .filter((part) => /\b(deliverable|deliverables|scope includes|outputs? include|you will (?:build|produce|deliver))\b/i.test(part))
    .slice(0, 12);
  const eligibilityLine = parts.find((part) =>
    /\b(eligibility|eligible|requirements?|must be|who can apply|qualifications?)\b/i.test(part),
  );
  const submissionLine = parts.find(
    (part) => /\b(submit|submission|proposal|apply by|application deadline)\b/i.test(part),
  );
  const deadlineLine = parts.find(
    (part) => /\b(?:deadline|due|apply by|closes?|last day)\b/i.test(part) && publishedDate(part),
  );
  const budgetLine = parts.find(
    (part) => /(?:\$|€|£|USD|EUR|GBP|CAD|AUD)\s?[\d,]+(?:\.\d+)?|\b(?:budget|compensation|fee)\b[^.]{0,80}\d/i.test(part),
  );
  let amount: number | null = null;
  let currency: string | null = null;
  if (budgetLine) {
    const match = budgetLine.match(/(\$|€|£|USD|EUR|GBP|CAD|AUD)\s?([\d,]+(?:\.\d+)?)/i);
    if (match) {
      amount = Number(match[2].replace(/,/g, ""));
      currency = match[1] === "$" ? "USD" : match[1] === "€" ? "EUR" : match[1] === "£" ? "GBP" : match[1].toUpperCase();
    }
  }
  return {
    deliverables: [...new Set(deliverables)],
    eligibility: eligibilityLine
      ? { text: eligibilityLine, sourceUrl, observedAt, kind: "published" }
      : {},
    submissionRules: submissionLine ?? null,
    deadlineAt: deadlineLine ? publishedDate(deadlineLine) : null,
    deadlineProvenance: deadlineLine
      ? { text: deadlineLine, sourceUrl, observedAt }
      : null,
    budgetProvenance: budgetLine
      ? {
          text: budgetLine,
          amount: Number.isFinite(amount) ? amount : null,
          currency,
          kind: /\b(?:estimated|estimate|approx(?:imately)?|up to|range)\b/i.test(budgetLine)
            ? "estimated"
            : "published",
          sourceUrl,
          observedAt,
        }
      : null,
  };
}
