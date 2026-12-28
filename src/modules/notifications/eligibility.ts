export interface AlertCandidate {
  trackActive: boolean;
  fitScore: number;
  excluded: boolean;
  available: boolean;
  consent: boolean;
  suppressed: boolean;
}

export function isEligible(candidate: AlertCandidate): boolean {
  return candidate.trackActive && candidate.fitScore > 0 && !candidate.excluded && candidate.available && candidate.consent && !candidate.suppressed;
}
