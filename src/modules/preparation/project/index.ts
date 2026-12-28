export function generateProjectProposal(deliverables: string[], rate: number): { proposal: string; estimate: string } {
  return { proposal: deliverables.join(", "), estimate: `Estimated ${rate} (labeled estimate)` };
}
