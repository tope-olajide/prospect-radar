export interface ProviderCandidate {
  name: string;
  operations: string[];
  verified: boolean;
  allowanceRemaining: number;
  freeEligible: boolean;
}

export function selectProvider(candidates: ProviderCandidate[], operation: string): ProviderCandidate | null {
  const eligible = candidates.filter(
    (c) => c.operations.includes(operation) && c.verified && c.allowanceRemaining > 0 && c.freeEligible,
  );
  if (eligible.length === 0) return null;
  return eligible.sort((a, b) => b.allowanceRemaining - a.allowanceRemaining)[0];
}

export function failover(candidates: ProviderCandidate[], operation: string, exclude: string[]): ProviderCandidate | null {
  return selectProvider(candidates.filter((c) => !exclude.includes(c.name)), operation);
}
