export interface ProviderCandidate {
  name: string;
  operations: string[];
  verified: boolean;
  allowanceRemaining: number;
  freeEligible: boolean;
  enabled?: boolean;
  connectionState?: string;
  expiresAt?: string | null;
  priority?: number;
  estimatedCost?: number;
  cacheFresh?: boolean;
  deniedHosts?: string[];
}

export interface SkippedProvider {
  name: string;
  reason: string;
}

export interface ProviderRouteDecision {
  selected: ProviderCandidate | null;
  cacheHit: boolean;
  reason: string;
  skipped: SkippedProvider[];
}

export interface RouteProviderRequest {
  operation: string;
  sourceUrl?: string;
  candidates: ProviderCandidate[];
  exclude?: string[];
  deniedHosts?: string[];
  now?: Date;
}

function hostOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function rejection(candidate: ProviderCandidate, request: RouteProviderRequest): string | null {
  if (request.exclude?.includes(candidate.name)) return "Provider already tried for this operation";
  if (candidate.enabled === false) return "Provider is disabled";
  if (!candidate.connectionState && !candidate.verified) return "Provider is not verified";
  if (candidate.connectionState && ["restricted", "setup", "unavailable", "reauthorization"].includes(candidate.connectionState)) {
    return "Provider connection is not ready";
  }
  if (!candidate.verified) return "Provider is not verified";
  if (!candidate.freeEligible) return "Free-only eligibility is not verified";
  if (candidate.expiresAt && candidate.expiresAt !== null && request.now) {
    const expiry = Date.parse(candidate.expiresAt);
    if (Number.isFinite(expiry) && expiry <= request.now.getTime()) return "Free eligibility expired";
  }
  if (!candidate.operations.includes(request.operation)) return `Operation ${request.operation} is not permitted`;
  if (!candidate.cacheFresh) {
    if (candidate.allowanceRemaining <= 0) return "Free allowance is exhausted";
    if ((candidate.estimatedCost ?? 1) > candidate.allowanceRemaining) {
      return "Estimated cost exceeds the free allowance";
    }
  }
  const host = hostOf(request.sourceUrl);
  if (
    host &&
    (request.deniedHosts?.some((item) => hostOf(item) === host || item.toLowerCase() === host) ||
      candidate.deniedHosts?.some((item) => hostOf(item) === host || item.toLowerCase() === host))
  ) {
    return "Source access was denied through this route";
  }
  return null;
}

export function selectProvider(candidates: ProviderCandidate[], operation: string): ProviderCandidate | null {
  const eligible = candidates.filter(
    (c) => c.operations.includes(operation) && c.verified && c.allowanceRemaining > 0 && c.freeEligible,
  );
  if (eligible.length === 0) return null;
  return eligible.sort((a, b) => {
    if (Boolean(b.cacheFresh) !== Boolean(a.cacheFresh)) return Number(b.cacheFresh) - Number(a.cacheFresh);
    return b.allowanceRemaining - a.allowanceRemaining;
  })[0];
}

export function failover(
  candidates: ProviderCandidate[],
  operation: string,
  exclude: string[],
): ProviderCandidate | null {
  return selectProvider(candidates.filter((c) => !exclude.includes(c.name)), operation);
}

export function routeProvider(request: RouteProviderRequest): ProviderRouteDecision {
  const skipped: SkippedProvider[] = [];
  const eligible: ProviderCandidate[] = [];
  for (const candidate of request.candidates) {
    const reason = rejection(candidate, request);
    if (reason) skipped.push({ name: candidate.name, reason });
    else eligible.push(candidate);
  }
  eligible.sort((a, b) => {
    if (Boolean(b.cacheFresh) !== Boolean(a.cacheFresh)) return Number(b.cacheFresh) - Number(a.cacheFresh);
    const priority = (a.priority ?? 100) - (b.priority ?? 100);
    if (priority !== 0) return priority;
    const cost = (a.estimatedCost ?? 1) - (b.estimatedCost ?? 1);
    if (cost !== 0) return cost;
    return b.allowanceRemaining - a.allowanceRemaining;
  });
  const selected = eligible[0] ?? null;
  if (!selected) {
    return {
      selected: null,
      cacheHit: false,
      reason: "No verified free-only provider is eligible for this operation.",
      skipped,
    };
  }
  return {
    selected,
    cacheHit: Boolean(selected.cacheFresh),
    reason: selected.cacheFresh
      ? `Fresh cached ${request.operation} result from ${selected.name}`
      : `Selected ${selected.name} for ${request.operation}: allowed, verified free-only and within allowance`,
    skipped,
  };
}
