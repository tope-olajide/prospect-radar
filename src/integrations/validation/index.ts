export interface ReadinessCheck {
  provider: string;
  verified: boolean;
  detail?: string;
}

export function validateConnectorReadiness(checks: ReadinessCheck[]): ReadinessCheck[] {
  return checks.map((c) => {
    if (!c.verified) return { ...c, detail: c.detail ?? "Not verified" };
    return c;
  });
}
