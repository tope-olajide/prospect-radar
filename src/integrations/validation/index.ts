export type ReadinessState =
  | "configured"
  | "verified"
  | "restricted"
  | "unavailable"
  | "unverified";

export interface ReadinessCheck {
  provider: string;
  verified: boolean;
  state?: ReadinessState;
  detail?: string;
}

export function validateConnectorReadiness(checks: ReadinessCheck[]): ReadinessCheck[] {
  return checks.map((check) => {
    if (!check.verified) {
      return {
        ...check,
        state: check.state ?? "unverified",
        detail: check.detail ?? "Not live-verified. A unit test or successful connector construction is not a probe.",
      };
    }
    return {
      ...check,
      state: "verified",
      detail: check.detail ?? "A recorded live operation completed for this provider.",
    };
  });
}
