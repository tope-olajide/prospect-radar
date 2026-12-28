export interface WeightedDimension {
  name: string;
  weight: number;
  score: number | null;
}

export function calculateTrackScore(dimensions: WeightedDimension[]): { score: number; unknowns: string[] } {
  let totalWeight = 0;
  let weighted = 0;
  const unknowns: string[] = [];
  for (const d of dimensions) {
    if (d.score === null) {
      unknowns.push(d.name);
      continue;
    }
    totalWeight += d.weight;
    weighted += d.weight * d.score;
  }
  const score = totalWeight > 0 ? weighted / totalWeight : 0;
  return { score, unknowns };
}
