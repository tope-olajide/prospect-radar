import fs from "node:fs";
import { classifyConnector, type ConnectorHealth } from "@/integrations/connector-health";

// Server-side gateway discovery for Fly Sprites connectors.
//
// `sprite-env connectors find <name>` prints a JSON document with a
// top-level `match` (connected, restricted, available, unsupported or none)
// and a nested `connector` object that carries the connector metadata,
// including `gateway_base_url`. The state is read from the top-level
// `match`; the gateway URL is read from the nested
// `connector.gateway_base_url`.

export const MAX_DISCOVERY_BYTES = 64 * 1024;
export const DEFAULT_DISCOVERY_TIMEOUT_MS = 5000;

export const FLY_MATCH_VALUES = [
  "connected",
  "restricted",
  "available",
  "unsupported",
  "none",
] as const;

export type FlyMatchValue = (typeof FLY_MATCH_VALUES)[number];

// Fixed, server-side operation allowlist per provider. Unknown operations
// are rejected regardless of what discovery reports.
// Derived from the design adapter table (specs/design.md,
// "Integration adapters").
export const OPERATION_MAP: Record<string, string[]> = {
  // Box: list approved folder children, inspect file metadata, download
  // selected files, create approved folders, upload generated files and
  // retrieve recorded versions.
  box: ["list", "read", "download", "create", "upload", "retrieve"],
  // Exa: POST search and contents only.
  exa: ["search", "contents"],
  // SerpApi: GET search, archived result reads and location lookup.
  serpapi: ["search", "read", "location"],
  // Firecrawl: POST v2 scrape, search and map, and GET credit usage.
  firecrawl: ["scrape", "search", "map", "usage"],
  // Tavily: POST search and extract, GET usage.
  tavily: ["search", "extract", "usage"],
  // Geonode: POST extract, map and search, optional bounded crawl and job
  // status.
  geonode: ["extract", "map", "search", "crawl", "status"],
  // Hyperbrowser: POST web fetch, search and bounded crawl, plus job status
  // and credit info.
  hyperbrowser: ["fetch", "search", "crawl", "status", "usage"],
  // Linkup: POST search and fetch, GET credit balance.
  linkup: ["search", "fetch", "balance"],
  // Browserbase: search and fetch when verified; optional short public
  // browser session only when permitted.
  browserbase: ["search", "fetch", "session"],
  // Clay: search approved public company fields and read balance.
  clay: ["search", "balance"],
  // Parallel: search and extract only by default.
  parallel: ["search", "extract"],
  // Resend: send one verification or alert message to the authorized
  // address; use signed webhooks for delivery state.
  resend: ["send", "webhook"],
  // Gemini: model listing, token counting if permitted, and structured
  // generateContent for approved minimal inputs.
  gemini: ["list", "count", "generate"],
  // Public boards: read published Greenhouse and Lever board endpoints for
  // known board identifiers.
  publicboards: ["read"],
  // Fly gateway: run fixed connector discovery on the server.
  fly: ["discover"],
  // GitHub: import selected repositories, summarize project purpose and
  // implementation, read and search repository metadata.
  github: ["read", "search"],
};

export interface ConnectorRoute {
  name: string;
  baseUrl: string;
  allowedOperations: string[];
}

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
  accessReason?: string;
  manageUrl?: string;
  setupUrl?: string;
  usageSnippet?: string;
  provider?: string;
  displayName?: string;
  connectorId?: string;
}

function normalizeProviderName(name: string): string {
  return name.trim().toLowerCase();
}

export function isKnownProvider(name: unknown): boolean {
  if (typeof name !== "string") return false;
  return Object.prototype.hasOwnProperty.call(
    OPERATION_MAP,
    normalizeProviderName(name),
  );
}

function isFlyMatchValue(value: unknown): value is FlyMatchValue {
  return (
    typeof value === "string" &&
    (FLY_MATCH_VALUES as readonly string[]).includes(value)
  );
}

// Fly match values that mean the connector is not usable at all.
function matchToState(match: FlyMatchValue): ConnectorState {
  switch (match) {
    case "connected":
      return "connected";
    case "restricted":
      return "restricted";
    case "available":
    case "none":
      // Missing access produces a setup state, not a successful
      // integration.
      return "setup";
    case "unsupported":
      return "unavailable";
  }
}

function stringField(obj: Record<string, unknown>, key: string): string | undefined {
  const value = obj[key];
  return typeof value === "string" ? value : undefined;
}

function malformedDiscovery(name: string): DiscoveredConnector {
  return {
    name,
    state: "unavailable",
    allowedOperations: [],
    reason: "malformed response",
  };
}

// A gateway URL must be an absolute http(s) URL. Protocol-relative URLs
// such as `//evil.example` are rejected.
export function isSafeGatewayUrl(url: unknown): url is string {
  if (typeof url !== "string" || url.length === 0) return false;
  if (url.startsWith("//")) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return parsed.protocol === "http:" || parsed.protocol === "https:";
}

// Paths must be absolute, must not be protocol-relative, must not contain
// traversal, backslashes, whitespace or percent-encoded traversal.
export function isTrustedPath(p: string): boolean {
  if (typeof p !== "string" || !p.startsWith("/")) return false;
  if (p.startsWith("//")) return false;
  if (p.includes("..") || p.includes("\\") || /[\s]/.test(p)) return false;
  if (/%[0-9a-fA-F]{2}/.test(p)) return false;
  return true;
}
export function parseConnectorDiscovery(
  name: string,
  raw: unknown,
): DiscoveredConnector {
  if (!isKnownProvider(name)) {
    return {
      name,
      state: "unavailable",
      allowedOperations: [],
      reason: "unknown provider",
    };
  }
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return malformedDiscovery(name);
    }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return malformedDiscovery(name);
  }
  const obj = raw as Record<string, unknown>;
  let serialized: string;
  try {
    serialized = JSON.stringify(obj);
  } catch {
    return malformedDiscovery(name);
  }
  if (serialized.length > MAX_DISCOVERY_BYTES) {
    return {
      name,
      state: "unavailable",
      allowedOperations: [],
      reason: "response too large",
    };
  }
  // The state is read from the top-level `match` field.
  const match = obj.match;
  if (!isFlyMatchValue(match)) {
    return malformedDiscovery(name);
  }
  const state = matchToState(match);
  // The connector object is nested under `connector`.
  const connectorRaw = obj.connector;
  if (connectorRaw !== null && connectorRaw !== undefined) {
    if (typeof connectorRaw !== "object" || Array.isArray(connectorRaw)) {
      return malformedDiscovery(name);
    }
  }
  const connectorObj =
    typeof connectorRaw === "object" && connectorRaw !== null
      ? (connectorRaw as Record<string, unknown>)
      : undefined;
  // The nested connector must belong to the requested provider.
  if (connectorObj) {
    const provider = stringField(connectorObj, "provider");
    if (
      provider !== undefined &&
      normalizeProviderName(provider) !== normalizeProviderName(name)
    ) {
      return {
        name,
        state: "unavailable",
        allowedOperations: [],
        reason: "unknown provider",
      };
    }
  }
  // The gateway URL comes from the nested connector.gateway_base_url and
  // must be a safe http(s) URL. A connected match must have a connector
  // with a safe gateway URL.
  let baseUrl: string | undefined;
  if (state === "connected") {
    if (!connectorObj) {
      return malformedDiscovery(name);
    }
    const url = stringField(connectorObj, "gateway_base_url");
    if (url === undefined || url === "") {
      return malformedDiscovery(name);
    }
    if (!isSafeGatewayUrl(url)) {
      return {
        name,
        state: "unavailable",
        allowedOperations: [],
        reason: "unsafe gateway URL",
      };
    }
    baseUrl = url;
  } else if (connectorObj) {
    const url = stringField(connectorObj, "gateway_base_url");
    if (url !== undefined && url !== "" && !isSafeGatewayUrl(url)) {
      return {
        name,
        state: "unavailable",
        allowedOperations: [],
        reason: "unsafe gateway URL",
      };
    }
  }
  // The fixed operation policy is authoritative; operations reported by a
  // response that are not in the fixed policy are rejected.
  const fixed = OPERATION_MAP[normalizeProviderName(name)] ?? [];
  const allowedOperations = state === "connected" ? fixed.slice() : [];
  let reason: string | undefined;
  if (state === "restricted") {
    reason =
      (connectorObj ? stringField(connectorObj, "access_reason") : undefined) ??
      stringField(obj, "reason") ??
      "restricted";
  } else if (state !== "connected") {
    const nextStep = stringField(obj, "next_step");
    reason = nextStep ?? stringField(obj, "reason") ?? "setup required";
  }
  return {
    name,
    state,
    baseUrl,
    allowedOperations,
    reason,
    accessReason: connectorObj ? stringField(connectorObj, "access_reason") : undefined,
    manageUrl: connectorObj ? stringField(connectorObj, "manage_url") : undefined,
    setupUrl: connectorObj ? stringField(connectorObj, "setup_url") : undefined,
    usageSnippet: connectorObj ? stringField(connectorObj, "usage_snippet") : undefined,
    provider: connectorObj ? stringField(connectorObj, "provider") : undefined,
    displayName: connectorObj ? stringField(connectorObj, "display_name") : undefined,
    connectorId: connectorObj ? stringField(connectorObj, "id") : undefined,
  };
}

// ---------------------------------------------------------------------------
// Server-side discovery transport.
// ---------------------------------------------------------------------------

export type DiscoveryCommandRunner = (args: string[]) => string | Promise<string>;

export interface DiscoverConnectorOptions {
  runner?: DiscoveryCommandRunner;
  timeoutMs?: number;
  providers?: string[];
}

export class DiscoveryTimeoutError extends Error {
  constructor() {
    super("discovery timed out");
    this.name = "DiscoveryTimeoutError";
  }
}

export function spriteEnvFindArgs(name: string): string[] {
  return ["connectors", "find", name];
}

function isTimeoutError(err: unknown): boolean {
  if (err && typeof err === "object" && (err as { code?: unknown }).code === "ETIMEDOUT") {
    return true;
  }
  return (
    err instanceof Error && /ETIMEDOUT|timed out/i.test(err.message)
  );
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new DiscoveryTimeoutError()),
      timeoutMs,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

// Default transport: run `sprite-env` in the current (Sprite) environment.
// The app runs inside the Sprite, so the sprite-env binary is provided by
// the Sprite environment. Output is bounded to MAX_DISCOVERY_BYTES and the
// command is bounded to `timeoutMs`.
export async function defaultSpriteEnvRunner(
  args: string[],
  timeoutMs: number,
): Promise<string> {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const execFileAsync = promisify(execFile);
  const spriteEnvBinary =
    process.env.PROSPECT_RADAR_SPRITE_ENV_BIN?.trim() ||
    (fs.existsSync("/.sprite/bin/sprite-env") ? "/.sprite/bin/sprite-env" : "sprite-env");
  try {
    const { stdout } = await execFileAsync(spriteEnvBinary, args, {
      timeout: timeoutMs,
      maxBuffer: MAX_DISCOVERY_BYTES,
    });
    return stdout;
  } catch (err) {
    if (isTimeoutError(err)) {
      throw new DiscoveryTimeoutError();
    }
    throw err;
  }
}

export async function discoverConnector(
  name: string,
  runnerOrOptions?: DiscoveryCommandRunner | DiscoverConnectorOptions,
): Promise<DiscoveredConnector> {
  const options: DiscoverConnectorOptions =
    typeof runnerOrOptions === "function"
      ? { runner: runnerOrOptions }
      : (runnerOrOptions ?? {});
  if (!isKnownProvider(name)) {
    return {
      name,
      state: "unavailable",
      allowedOperations: [],
      reason: "unknown provider",
    };
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_DISCOVERY_TIMEOUT_MS;
  const runCommand = (args: string[]): string | Promise<string> => {
    if (options.runner) {
      return options.runner(args);
    }
    return defaultSpriteEnvRunner(args, timeoutMs);
  };
  let raw: string;
  try {
    const maybePromise = runCommand(spriteEnvFindArgs(name)) as
      | string
      | Promise<string>;
    const output =
      typeof maybePromise === "string"
        ? maybePromise
        : await withTimeout(maybePromise, timeoutMs);
    if (typeof output !== "string") {
      throw new Error("invalid discovery output");
    }
    raw = output;
  } catch (err) {
    if (err instanceof DiscoveryTimeoutError) {
      return {
        name,
        state: "unavailable",
        allowedOperations: [],
        reason: "discovery timed out",
      };
    }
    return {
      name,
      state: "unavailable",
      allowedOperations: [],
      reason: "discovery failed",
    };
  }
  if (raw.length > MAX_DISCOVERY_BYTES) {
    return {
      name,
      state: "unavailable",
      allowedOperations: [],
      reason: "response too large",
    };
  }
  return parseConnectorDiscovery(name, raw);
}

// ---------------------------------------------------------------------------
// Operation and path policy helpers.
// ---------------------------------------------------------------------------

export function isOperationAllowed(
  route: { allowedOperations: string[] },
  operation: string,
): boolean {
  return route.allowedOperations.includes(operation);
}

export function redactGatewayUrl(route: ConnectorRoute): Omit<ConnectorRoute, "baseUrl"> & { baseUrl: "[redacted]" } {
  return { name: route.name, baseUrl: "[redacted]", allowedOperations: route.allowedOperations };
}

export function redactConnector(route: DiscoveredConnector): Omit<DiscoveredConnector, "baseUrl"> & { baseUrl: "[redacted]" | undefined } {
  return { ...route, baseUrl: route.baseUrl ? "[redacted]" : undefined };
}

export function validateOperation(
  route: DiscoveredConnector | ConnectorRoute,
  operation: string,
): boolean {
  // Operation authorization requires a connected discovery result.
  if (!("state" in route) || route.state !== "connected") return false;
  // Unknown providers are rejected, even when the caller supplies an
  // operation list.
  if (!isKnownProvider(route.name)) return false;
  if (!isOperationAllowed(route, operation)) return false;
  const fixed = OPERATION_MAP[normalizeProviderName(route.name)] ?? [];
  return fixed.includes(operation);
}

// Connect a discovery result to the server-side connector health service.
export function toConnectorHealth(
  discovered: DiscoveredConnector,
): ConnectorHealth {
  let state: ConnectorState;
  if (discovered.state === "connected") {
    state = classifyConnector({
      hasCredentials: true,
      reachable: true,
      allowedOperations: discovered.allowedOperations,
    });
  } else if (discovered.state === "restricted") {
    state = classifyConnector({
      hasCredentials: true,
      reachable: true,
      allowedOperations: [],
      requestedOperation: "list",
    });
  } else if (discovered.state === "unavailable") {
    state = classifyConnector({
      hasCredentials: true,
      reachable: false,
      allowedOperations: [],
    });
  } else if (discovered.state === "reauthorization") {
    state = classifyConnector({
      hasCredentials: true,
      reachable: true,
      allowedOperations: [],
      tokenExpired: true,
    });
  } else {
    state = classifyConnector({
      hasCredentials: false,
      reachable: false,
      allowedOperations: [],
    });
  }
  return { name: discovered.name, state, reason: discovered.reason };
}

// Bound discovery concurrency so unavailable providers cannot make the
// health endpoint excessively slow.
export const DISCOVERY_CONCURRENCY = 4;

// Discover every known provider through the server-side transport and map
// the results into connector health entries.
export async function getConnectorHealth(
  options?: DiscoverConnectorOptions,
): Promise<ConnectorHealth[]> {
  const requested = options?.providers ?? Object.keys(OPERATION_MAP);
  const names = Array.from(
    new Set(
      requested
        .map(normalizeProviderName)
        .filter((name) => isKnownProvider(name)),
    ),
  );
  const discovered: DiscoveredConnector[] = [];
  for (let i = 0; i < names.length; i += DISCOVERY_CONCURRENCY) {
    const batch = names.slice(i, i + DISCOVERY_CONCURRENCY);
    const results = await Promise.all(
      batch.map((name) => discoverConnector(name, options)),
    );
    discovered.push(...results);
  }
  return discovered.map((d) => toConnectorHealth(d));
}
