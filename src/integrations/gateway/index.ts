export interface ConnectorRoute {
  name: string;
  baseUrl: string;
  allowedOperations: string[];
}

// Fixed, server-side operation allowlist per provider. Unknown operations are
// rejected regardless of what discovery reports.
export const OPERATION_MAP: Record<string, string[]> = {
  box: ["list", "read", "upload", "search"],
  tavily: ["search", "extract"],
  github: ["read", "search"],
};

export type ConnectorState =
  | "connected"
  | "setup"
  | "restricted"
  | "reauthorization"
  | "unavailable";

export interface DiscoveredConnector {
  name: string;
  state: ConnectorState;
  baseUrl?: string;
  allowedOperations: string[];
  reason?: string;
}

export const MAX_DISCOVERY_BYTES = 64 * 1024;

function safeState(raw: unknown): ConnectorState {
  if (typeof raw !== "string") return "setup";
  const v = raw.toLowerCase();
  if (v === "connected" || v === "available") return "connected";
  if (v === "restricted") return "restricted";
  if (v === "reauthorization" || v === "reauth" || v === "token_expired") return "reauthorization";
  if (v === "none" || v === "setup" || v === "setup_required") return "setup";
  if (v === "unavailable" || v === "error") return "unavailable";
  return "setup";
}

export function parseConnectorDiscovery(
  name: string,
  raw: unknown,
): DiscoveredConnector {
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return { name, state: "setup", allowedOperations: [], reason: "malformed response" };
    }
  }
  if (!raw || typeof raw !== "object") {
    return { name, state: "setup", allowedOperations: [], reason: "malformed response" };
  }
  const obj = raw as Record<string, unknown>;
  // Bound size
  const serialized = JSON.stringify(obj);
  if (serialized.length > MAX_DISCOVERY_BYTES) {
    return { name, state: "unavailable", allowedOperations: [], reason: "response too large" };
  }

  const state = safeState(obj.state ?? obj.status ?? obj.connection);
  const baseUrl =
    typeof obj.gateway_base_url === "string"
      ? obj.gateway_base_url
      : typeof obj.baseUrl === "string"
        ? obj.baseUrl
        : undefined;

  // Only expose baseUrl when connected.
  const exposedBaseUrl = state === "connected" ? baseUrl : undefined;

  const reportedOps = Array.isArray(obj.allowed_operations)
    ? obj.allowed_operations.filter((o): o is string => typeof o === "string")
    : Array.isArray(obj.allowedOperations)
      ? obj.allowedOperations.filter((o): o is string => typeof o === "string")
      : [];

  const fixed = OPERATION_MAP[name.toLowerCase()] ?? [];
  const allowedOperations = reportedOps.filter((op) => fixed.includes(op));

  let reason: string | undefined;
  if (state !== "connected") {
    reason = typeof obj.reason === "string" ? obj.reason : typeof obj.detail === "string" ? obj.detail : "setup required";
  }

  return {
    name,
    state,
    baseUrl: exposedBaseUrl,
    allowedOperations: state === "connected" ? allowedOperations : [],
    reason,
  };
}

export function discoverConnector(
  name: string,
  runner: (args: string[]) => string,
): DiscoveredConnector {
  let raw: string;
  try {
    raw = runner(["connectors", "find", name, "--json"]);
  } catch {
    return { name, state: "unavailable", allowedOperations: [], reason: "discovery failed" };
  }
  if (typeof raw !== "string" || raw.length > MAX_DISCOVERY_BYTES) {
    return { name, state: "unavailable", allowedOperations: [], reason: "invalid discovery output" };
  }
  return parseConnectorDiscovery(name, raw);
}

// Backwards-compatible env-based discovery (deprecated).
export function discoverGateways(env: Record<string, string | undefined>): ConnectorRoute[] {
  const routes: ConnectorRoute[] = [];
  for (const [key, value] of Object.entries(env)) {
    if (key.startsWith("CONNECTOR_") && key.endsWith("_URL") && value) {
      const name = key.replace(/^CONNECTOR_/, "").replace(/_URL$/, "").toLowerCase();
      const opsKey = `CONNECTOR_${name.toUpperCase()}_OPS`;
      const ops = (env[opsKey] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      const fixed = OPERATION_MAP[name] ?? ops;
      const allowedOperations = ops.filter((o) => fixed.includes(o));
      routes.push({ name, baseUrl: value, allowedOperations });
    }
  }
  return routes;
}

export function isOperationAllowed(route: { allowedOperations: string[] }, operation: string): boolean {
  return route.allowedOperations.includes(operation);
}

export function redactGatewayUrl(route: ConnectorRoute): Omit<ConnectorRoute, "baseUrl"> & { baseUrl: "[redacted]" } {
  return { name: route.name, baseUrl: "[redacted]", allowedOperations: route.allowedOperations };
}

export function redactConnector(route: DiscoveredConnector): Omit<DiscoveredConnector, "baseUrl"> & { baseUrl: "[redacted]" | undefined } {
  return { ...route, baseUrl: route.baseUrl ? "[redacted]" : undefined };
}

// Operation/path validation before any network request.
export function validateOperation(route: DiscoveredConnector | ConnectorRoute, operation: string): boolean {
  if (!isOperationAllowed(route as any, operation)) return false;
  const fixed = OPERATION_MAP[(route as any).name?.toLowerCase?.() ?? ""] ?? [];
  if (fixed.length && !fixed.includes(operation)) return false;
  return true;
}

export function isTrustedPath(p: string): boolean {
  if (typeof p !== "string" || !p.startsWith("/")) return false;
  if (p.includes("..") || p.includes("\\") || /[\s]/.test(p)) return false;
  return true;
}
