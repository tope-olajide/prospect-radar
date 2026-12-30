import type Database from "better-sqlite3";

export type UsageUnit = "request" | "page" | "credit" | "token" | "currency";

export interface UnitLimit {
  allowance?: number;
  monthly?: number;
  daily?: number;
  hourly?: number;
  perRun?: number;
  safetyReserve?: number;
}

export interface ProviderSettings {
  provider: string;
  priority: number;
  enabled: boolean;
  freeOnly: boolean;
  verified: boolean;
}

export interface ProviderPolicy extends ProviderSettings {
  workspaceId: string;
  connectionState: string;
  allowedOperations: string[];
  limits: Partial<Record<UsageUnit, UnitLimit>>;
  verifiedAt: string | null;
  expiresAt: string | null;
  policyRevision: number;
  lastCheckedAt: string | null;
  updatedAt: string;
}

export interface ProviderCatalogEntry {
  provider: string;
  label: string;
  description: string;
  operations: string[];
  units: UsageUnit[];
  priority: number;
  setupGuidance: string;
  paid?: boolean;
}

export const PROVIDER_CATALOG: ProviderCatalogEntry[] = [
  {
    provider: "exa",
    label: "Exa",
    description: "Semantic search and selected page contents.",
    operations: ["search", "contents"],
    units: ["request", "page"],
    priority: 10,
    setupGuidance: "Connect Exa in Fly and verify a free-only account before unattended scans.",
  },
  {
    provider: "serpapi",
    label: "SerpApi Google Jobs",
    description: "Structured Google Jobs results and application links.",
    operations: ["search", "read", "location"],
    units: ["request", "page"],
    priority: 20,
    setupGuidance: "Connect SerpApi in Fly and set separate hourly and monthly request limits.",
  },
  {
    provider: "publicboards",
    label: "Public job boards",
    description: "Published Greenhouse and Lever board records for known board identifiers.",
    operations: ["read"],
    units: ["request"],
    priority: 5,
    setupGuidance: "No credentials are required. Use only public board identifiers.",
  },
  {
    provider: "resend",
    label: "Resend",
    description: "Verification messages and opt-in opportunity alerts to the workspace owner.",
    operations: ["send", "webhook"],
    units: ["request"],
    priority: 60,
    setupGuidance:
      "Connect a sending-only Resend key through Fly, configure an approved sender domain and webhook signing secret, and set explicit request limits.",
    paid: true,
  },
  {
    provider: "firecrawl",
    label: "Firecrawl",
    description: "Web search, page extraction and bounded site mapping.",
    operations: ["search", "scrape", "map", "usage"],
    units: ["request", "page", "credit"],
    priority: 30,
    setupGuidance: "Connect Firecrawl in Fly and verify a free-only allowance before use.",
  },
  {
    provider: "tavily",
    label: "Tavily",
    description: "Web search and extraction for public pages.",
    operations: ["search", "extract", "usage"],
    units: ["request", "credit"],
    priority: 32,
    setupGuidance: "Connect Tavily in Fly and verify a free-only allowance before use.",
  },
  {
    provider: "geonode",
    label: "Geonode",
    description: "Public search, extraction and site mapping.",
    operations: ["extract", "map", "search", "crawl", "status"],
    units: ["request", "page", "credit"],
    priority: 34,
    setupGuidance: "Connect Geonode in Fly and verify a free-only allowance before use.",
  },
  {
    provider: "hyperbrowser",
    label: "Hyperbrowser",
    description: "Search, fetch and bounded browser collection.",
    operations: ["fetch", "search", "crawl", "status", "usage"],
    units: ["request", "page", "credit"],
    priority: 36,
    setupGuidance: "Connect Hyperbrowser in Fly and verify a free-only allowance before use.",
  },
  {
    provider: "linkup",
    label: "Linkup",
    description: "Optional specialist search and page fetch.",
    operations: ["search", "fetch", "balance"],
    units: ["request", "credit"],
    priority: 40,
    setupGuidance: "Optional. Connect in Fly and verify free-only eligibility before enabling.",
  },
  {
    provider: "browserbase",
    label: "Browserbase",
    description: "Optional search, fetch and short public browser sessions.",
    operations: ["search", "fetch", "session"],
    units: ["request", "page", "credit"],
    priority: 42,
    setupGuidance: "Optional. Keep budgeted browser sessions off unless explicitly verified.",
  },
  {
    provider: "clay",
    label: "Clay",
    description: "Optional public company-field search without contact enrichment.",
    operations: ["search", "balance"],
    units: ["request", "credit"],
    priority: 44,
    setupGuidance: "Optional. Only public business fields are permitted; paid enrichment stays disabled.",
  },
  {
    provider: "parallel",
    label: "Parallel",
    description: "Optional bounded search and extraction.",
    operations: ["search", "extract"],
    units: ["request", "credit"],
    priority: 46,
    setupGuidance: "Optional. Paid tasks and monitors stay disabled until separately verified.",
  },
];

const UNITS: UsageUnit[] = ["request", "page", "credit", "token", "currency"];

function isUnit(value: unknown): value is UsageUnit {
  return typeof value === "string" && UNITS.includes(value as UsageUnit);
}

function finiteNonnegative(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function validateProviderSettings(settings: {
  provider?: string;
  priority?: number;
  enabled?: boolean;
  freeOnly?: boolean;
  verified?: boolean;
  allowedOperations?: string[];
  limits?: Partial<Record<UsageUnit, UnitLimit>>;
  expiresAt?: string | null;
}): string[] {
  const errors: string[] = [];
  const provider = settings.provider ? PROVIDER_CATALOG.find((entry) => entry.provider === settings.provider) : undefined;
  if (settings.provider && !provider) errors.push("Unknown provider");
  if (settings.enabled && !settings.verified) errors.push("Provider must be verified before enabling");
  if (settings.enabled && settings.freeOnly === false && provider?.paid !== true) {
    errors.push("Paid overages must remain disabled");
  }
  if (settings.enabled && provider?.paid === true && !settings.limits?.request) {
    errors.push("A request budget is required for a paid provider");
  }
  if (settings.priority !== undefined && (!Number.isInteger(settings.priority) || settings.priority < 1)) {
    errors.push("Priority must be a positive integer");
  }
  if (settings.allowedOperations && provider) {
    for (const operation of settings.allowedOperations) {
      if (!provider.operations.includes(operation)) errors.push(`Unsupported operation: ${operation}`);
    }
  }
  if (settings.limits) {
    for (const [unit, limit] of Object.entries(settings.limits)) {
      if (!isUnit(unit) || !limit) {
        errors.push("Unknown budget unit");
        continue;
      }
      for (const value of Object.values(limit)) {
        if (value !== undefined && !finiteNonnegative(value)) errors.push(`Invalid ${unit} limit`);
      }
    }
  }
  if (settings.expiresAt && Number.isNaN(Date.parse(settings.expiresAt))) errors.push("Invalid expiry");
  return errors;
}

export function sortProviders<T extends { priority: number; enabled?: boolean }>(settings: T[]): T[] {
  return [...settings].sort((a, b) => {
    if (Boolean(a.enabled) !== Boolean(b.enabled)) return a.enabled ? -1 : 1;
    return a.priority - b.priority;
  });
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

function defaultPolicy(workspaceId: string, provider: ProviderCatalogEntry): ProviderPolicy {
  return {
    workspaceId,
    provider: provider.provider,
    enabled: false,
    priority: provider.priority,
    freeOnly: provider.paid !== true,
    verified: false,
    connectionState: "untested",
    allowedOperations: provider.operations.slice(),
    limits: {},
    verifiedAt: null,
    expiresAt: null,
    policyRevision: 0,
    lastCheckedAt: null,
    updatedAt: new Date(0).toISOString(),
  };
}

export function getProviderPolicy(
  sqlite: Database.Database,
  workspaceId: string,
  providerName: string,
): ProviderPolicy | null {
  const provider = PROVIDER_CATALOG.find((entry) => entry.provider === providerName);
  if (!provider) return null;
  const row = sqlite
    .prepare("SELECT * FROM provider_policies WHERE workspace_id = ? AND provider = ?")
    .get(workspaceId, provider.provider) as Record<string, unknown> | undefined;
  if (!row) return defaultPolicy(workspaceId, provider);
  return {
    workspaceId,
    provider: provider.provider,
    enabled: Number(row.enabled) === 1,
    priority: Number(row.priority),
    freeOnly: Number(row.free_only) === 1,
    verified: Number(row.verified_free) === 1,
    connectionState: String(row.connection_state),
    allowedOperations: parseJson<string[]>(String(row.allowed_operations_json), []),
    limits: parseJson<Partial<Record<UsageUnit, UnitLimit>>>(String(row.limits_json), {}),
    verifiedAt: row.verified_at ? String(row.verified_at) : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    policyRevision: Number(row.policy_revision),
    lastCheckedAt: row.last_checked_at ? String(row.last_checked_at) : null,
    updatedAt: String(row.updated_at),
  };
}

export function listProviderPolicies(sqlite: Database.Database, workspaceId: string): ProviderPolicy[] {
  return sortProviders(
    PROVIDER_CATALOG.map((provider) => getProviderPolicy(sqlite, workspaceId, provider.provider)!),
  );
}

export interface ProviderPolicyInput {
  enabled: boolean;
  priority: number;
  freeOnly: boolean;
  verified: boolean;
  connectionState?: string;
  allowedOperations?: string[];
  limits?: Partial<Record<UsageUnit, UnitLimit>>;
  verifiedAt?: string | null;
  expiresAt?: string | null;
  lastCheckedAt?: string | null;
}

export function upsertProviderPolicy(
  sqlite: Database.Database,
  workspaceId: string,
  providerName: string,
  input: ProviderPolicyInput,
): ProviderPolicy {
  const provider = PROVIDER_CATALOG.find((entry) => entry.provider === providerName);
  if (!provider) throw new Error("Unknown provider");
  const errors = validateProviderSettings({ ...input, provider: provider.provider });
  if (errors.length > 0) throw new Error(errors[0]);
  const existing = getProviderPolicy(sqlite, workspaceId, provider.provider)!;
  const now = new Date().toISOString();
  const revision = existing.policyRevision + 1;
  const allowed = (input.allowedOperations ?? existing.allowedOperations).filter((operation) =>
    provider.operations.includes(operation),
  );
  const verifiedAt = input.verified
    ? input.verifiedAt === undefined
      ? existing.verifiedAt ?? now
      : input.verifiedAt
    : null;
  sqlite
    .prepare(
      `INSERT INTO provider_policies
        (workspace_id, provider, enabled, priority, free_only, verified_free, connection_state,
         allowed_operations_json, limits_json, verified_at, expires_at, safety_reserve_json,
         policy_revision, last_checked_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, ?)
       ON CONFLICT(workspace_id, provider) DO UPDATE SET
         enabled = excluded.enabled, priority = excluded.priority, free_only = excluded.free_only,
         verified_free = excluded.verified_free, connection_state = excluded.connection_state,
         allowed_operations_json = excluded.allowed_operations_json, limits_json = excluded.limits_json,
         verified_at = excluded.verified_at, expires_at = excluded.expires_at,
         policy_revision = excluded.policy_revision, last_checked_at = excluded.last_checked_at,
         updated_at = excluded.updated_at`,
    )
    .run(
      workspaceId,
      provider.provider,
      input.enabled ? 1 : 0,
      input.priority,
      input.freeOnly ? 1 : 0,
      input.verified ? 1 : 0,
      input.connectionState ?? existing.connectionState,
      JSON.stringify(allowed),
      JSON.stringify(input.limits ?? existing.limits),
      verifiedAt,
      input.expiresAt ?? null,
      revision,
      input.lastCheckedAt ?? existing.lastCheckedAt,
      now,
    );
  return getProviderPolicy(sqlite, workspaceId, provider.provider)!;
}

export function recordProviderCheck(
  sqlite: Database.Database,
  workspaceId: string,
  providerName: string,
  input: {
    connectionState: string;
    allowedOperations?: string[];
    verifiedFree?: boolean;
    expiresAt?: string | null;
    limits?: Partial<Record<UsageUnit, UnitLimit>>;
  },
): ProviderPolicy | null {
  const existing = getProviderPolicy(sqlite, workspaceId, providerName);
  if (!existing) return null;
  return upsertProviderPolicy(sqlite, workspaceId, providerName, {
    enabled: existing.enabled && (input.verifiedFree ?? existing.verified),
    priority: existing.priority,
    freeOnly: true,
    verified: input.verifiedFree ?? existing.verified,
    connectionState: input.connectionState,
    allowedOperations: input.allowedOperations ?? existing.allowedOperations,
    limits: input.limits ?? existing.limits,
    expiresAt: input.expiresAt ?? existing.expiresAt,
    lastCheckedAt: new Date().toISOString(),
  });
}

export function providerReadyForUnattended(policy: ProviderPolicy, now = new Date()): string | null {
  if (!policy.enabled) return "Provider is disabled";
  if (!policy.verified) return "Provider eligibility is not verified";
  if (!policy.freeOnly && policy.provider !== "resend") return "Free-only eligibility is not verified";
  if (policy.expiresAt && Date.parse(policy.expiresAt) <= now.getTime()) return "Provider eligibility expired";
  if (policy.connectionState !== "connected" && policy.connectionState !== "untested") {
    return "Provider connection is not ready";
  }
  return null;
}
