const STOP_WORDS = new Set([
  "and", "the", "for", "with", "from", "that", "this", "into", "over", "your",
  "you", "are", "our", "their", "companies", "seeking", "published", "projects",
  "jobs", "job", "role", "roles", "work", "remote", "hybrid", "onsite",
]);

const GENERIC_QUERY_PHRASES = [
  /^companies seeking\s+/i,
  /^published projects\s+/i,
];

/**
 * A transparent keyword screen, not a prediction of success. Search terms
 * come from the workspace's own preferences and confirmed profile facts.
 */
export function scoreOpportunityMatch(
  input: { title: string; description: string | null },
  queries: string[],
): { score: number; potentialFit: boolean; explanation: string } {
  const terms = new Set<string>();
  for (const query of queries) {
    let cleaned = query;
    for (const phrase of GENERIC_QUERY_PHRASES) cleaned = cleaned.replace(phrase, "");
    for (const raw of cleaned.toLowerCase().split(/[^a-z0-9+#.-]+/)) {
      const term = raw.replace(/^[.-]+|[.-]+$/g, "");
      if (term.length < 2 || STOP_WORDS.has(term) || /^\d+$/.test(term)) continue;
      terms.add(term);
    }
  }

  const allTerms = [...terms];
  if (allTerms.length === 0) {
    return {
      score: 0,
      potentialFit: false,
      explanation:
        "No specific search terms were available to compare. Review the source and your opportunity preferences.",
    };
  }

  const title = input.title.toLowerCase();
  const description = (input.description ?? "").toLowerCase();
  const titleMatches: string[] = [];
  const descriptionMatches: string[] = [];
  let matchedWeight = 0;
  for (const term of allTerms) {
    if (title.includes(term)) {
      titleMatches.push(term);
      matchedWeight += 2;
    } else if (description.includes(term)) {
      descriptionMatches.push(term);
      matchedWeight += 1;
    }
  }
  const totalWeight = allTerms.length * 2;
  const rawScore = 20 + 70 * (matchedWeight / totalWeight);
  const score = Math.max(0, Math.min(95, Math.round(rawScore)));
  const matched = [...titleMatches, ...descriptionMatches];
  const shown = matched.slice(0, 6).join(", ");
  const remaining = matched.length - Math.min(6, matched.length);
  const matchedText = matched.length > 0
    ? `Matched ${matched.length} of ${allTerms.length} search terms: ${shown}${remaining > 0 ? `, +${remaining} more` : ""}.`
    : `Matched none of the ${allTerms.length} search terms.`;
  return {
    score,
    potentialFit: score >= 70,
    explanation: `${matchedText} The terms come from your preferences and confirmed profile facts. This is a keyword screen of the listed title and description, not a prediction of success.`,
  };
}

export function matchLabel(score: number | null | undefined): string {
  if (score === null || score === undefined) return "Not scored";
  if (score >= 70) return "Strong match";
  if (score >= 45) return "Possible match";
  return "Weak match";
}
