export interface ProviderSettings {
  provider: string;
  priority: number;
  enabled: boolean;
  freeOnly: boolean;
  verified: boolean;
}

export function validateProviderSettings(s: ProviderSettings): string[] {
  const errors: string[] = [];
  if (s.freeOnly && !s.verified) errors.push("Unverified trial cannot be enabled in free-only mode");
  if (s.enabled && !s.verified) errors.push("Provider must be verified before enabling");
  return errors;
}

export function sortProviders(settings: ProviderSettings[]): ProviderSettings[] {
  return [...settings].sort((a, b) => a.priority - b.priority);
}
