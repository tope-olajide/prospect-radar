export function generateCareerDoc(facts: string[], opportunity: string): { title: string; body: string; warnings: string[] } {
  const warnings: string[] = [];
  if (facts.length === 0) warnings.push("Missing evidence");
  return { title: `Resume for ${opportunity}`, body: facts.join("\n"), warnings };
}
