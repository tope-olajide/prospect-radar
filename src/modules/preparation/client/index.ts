export function generateClientPrep(facts: string[], client: string): { brief: string; outreach: string } {
  return { brief: `Brief for ${client}`, outreach: `Hi ${client}, ${facts.join(", ")}` };
}
