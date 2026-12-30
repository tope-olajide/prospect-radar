import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

export interface SafeHttpOptions {
  allowedSchemes: string[];
  allowedHosts?: string[];
  maxBytes: number;
  maxRedirects?: number;
  timeoutMs?: number;
  resolve?: (hostname: string) => Promise<ResolvedAddress[]>;
  transport?: SafeHttpTransport;
}

export interface SafeHttpRequest {
  url: URL;
  address: ResolvedAddress;
  method: string;
  headers: Record<string, string>;
  signal: AbortSignal;
}

export interface SafeHttpResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: AsyncIterable<Uint8Array> | Uint8Array | string;
}

export type SafeHttpTransport = (request: SafeHttpRequest) => Promise<SafeHttpResponse>;

export interface SafeHttpResult {
  text: string;
  url: string;
  status: number;
  contentType: string | null;
}

export class SafeHttpError extends Error {
  constructor(
    public readonly code:
      | "INVALID_URL"
      | "DISALLOWED_SCHEME"
      | "DISALLOWED_HOST"
      | "BLOCKED_ADDRESS"
      | "DNS_FAILED"
      | "TOO_MANY_REDIRECTS"
      | "RESPONSE_TOO_LARGE"
      | "TIMEOUT"
      | "HTTP_ERROR"
      | "INVALID_RESPONSE",
    message: string,
  ) {
    super(message);
    this.name = "SafeHttpError";
  }
}

const blockedV4 = new net.BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blockedV4.addSubnet(network, prefix, "ipv4");
}

const blockedV6 = new net.BlockList();
for (const [network, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
  ["2001:db8::", 32],
  ["64:ff9b::", 96],
  ["2001::", 32],
] as const) {
  blockedV6.addSubnet(network, prefix, "ipv6");
}

function unbracket(hostname: string): string {
  return hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;
}

export function isPublicIp(address: string): boolean {
  const host = unbracket(address).split("%")[0];
  const family = net.isIP(host);
  if (family === 4) return !blockedV4.check(host, "ipv4");
  if (family !== 6) return false;
  const lower = host.toLowerCase();
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return !blockedV4.check(mapped[1], "ipv4");
  const hexMapped = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMapped) {
    const high = parseInt(hexMapped[1], 16);
    const low = parseInt(hexMapped[2], 16);
    const v4 = `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
    return !blockedV4.check(v4, "ipv4");
  }
  return !blockedV6.check(host, "ipv6");
}

function isDisallowedHostname(hostname: string): boolean {
  const host = unbracket(hostname).toLowerCase().replace(/\.$/, "");
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  );
}

export function validateUrl(url: string, allowedSchemes: string[]): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (allowedSchemes.indexOf(parsed.protocol.replace(":", "")) === -1) return null;
  if (parsed.username || parsed.password) return null;
  const host = unbracket(parsed.hostname);
  if (!host || isDisallowedHostname(host)) return null;
  if (net.isIP(host) && !isPublicIp(host)) return null;
  if (host !== host.toLowerCase()) return null;
  return parsed;
}

function validateAllowedHost(url: URL, allowedHosts?: string[]): void {
  if (!allowedHosts || allowedHosts.length === 0) return;
  const host = url.hostname.toLowerCase();
  const permitted = allowedHosts.some((entry) => {
    const candidate = entry.toLowerCase();
    return host === candidate || host.endsWith(`.${candidate}`);
  });
  if (!permitted) throw new SafeHttpError("DISALLOWED_HOST", "This source host is not permitted.");
}

async function defaultResolve(hostname: string): Promise<ResolvedAddress[]> {
  const results = await dns.lookup(unbracket(hostname), { all: true, verbatim: true });
  return results.map((result) => ({
    address: result.address,
    family: result.family === 6 ? 6 : 4,
  }));
}

async function resolveChecked(url: URL, options: SafeHttpOptions): Promise<ResolvedAddress> {
  const host = unbracket(url.hostname);
  if (isDisallowedHostname(host)) {
    throw new SafeHttpError("BLOCKED_ADDRESS", "This destination is not permitted.");
  }
  if (net.isIP(host)) {
    if (!isPublicIp(host)) throw new SafeHttpError("BLOCKED_ADDRESS", "This destination is not permitted.");
    return { address: host, family: net.isIP(host) === 6 ? 6 : 4 };
  }
  let addresses: ResolvedAddress[];
  try {
    addresses = await (options.resolve ?? defaultResolve)(host);
  } catch {
    throw new SafeHttpError("DNS_FAILED", "The source could not be resolved.");
  }
  if (addresses.length === 0) {
    throw new SafeHttpError("DNS_FAILED", "The source could not be resolved.");
  }
  if (addresses.some((entry) => !isPublicIp(entry.address))) {
    throw new SafeHttpError("BLOCKED_ADDRESS", "This destination is not permitted.");
  }
  const selected = addresses[0];
  return { address: unbracket(selected.address), family: selected.family };
}

function defaultTransport(request: SafeHttpRequest): Promise<SafeHttpResponse> {
  return new Promise((resolve, reject) => {
    const implementation = request.url.protocol === "https:" ? https : http;
    const outgoing = implementation.request(
      request.url,
      {
        method: request.method,
        headers: request.headers,
        signal: request.signal,
        servername: request.url.protocol === "https:" ? request.url.hostname : undefined,
        lookup: (_hostname, _lookupOptions, callback) => {
          callback(null, request.address.address, request.address.family);
        },
      },
      (incoming) => {
        resolve({
          status: incoming.statusCode ?? 0,
          headers: incoming.headers,
          body: incoming,
        });
      },
    );
    outgoing.on("error", reject);
    outgoing.end();
  });
}

function redirectLocation(response: SafeHttpResponse): string | null {
  const raw = response.headers.location;
  return Array.isArray(raw) ? raw[0] ?? null : raw ?? null;
}

function crossOriginHeaders(
  headers: Record<string, string>,
  from: URL,
  to: URL,
): Record<string, string> {
  if (from.origin === to.origin) return headers;
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (lower === "authorization" || lower === "cookie" || lower === "proxy-authorization") continue;
    result[key] = value;
  }
  return result;
}

async function readBody(response: SafeHttpResponse, maxBytes: number): Promise<Uint8Array> {
  if (typeof response.body === "string") {
    const bytes = new Uint8Array(Buffer.from(response.body));
    if (bytes.byteLength > maxBytes) {
      throw new SafeHttpError("RESPONSE_TOO_LARGE", "The source response was too large.");
    }
    return bytes;
  }
  if (response.body instanceof Uint8Array) {
    if (response.body.byteLength > maxBytes) {
      throw new SafeHttpError("RESPONSE_TOO_LARGE", "The source response was too large.");
    }
    return response.body;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.byteLength;
    if (total > maxBytes) {
      throw new SafeHttpError("RESPONSE_TOO_LARGE", "The source response was too large.");
    }
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof SafeHttpError ||
    (error instanceof Error && (error.name === "AbortError" || /aborted|timeout/i.test(error.message)))
  );
}

export async function safeFetchDetailed(
  input: URL,
  options: SafeHttpOptions & { method?: string; headers?: Record<string, string> },
): Promise<SafeHttpResult> {
  let current = input;
  let method = (options.method ?? "GET").toUpperCase();
  let headers = { ...(options.headers ?? {}) };
  const maxRedirects = options.maxRedirects ?? 5;
  const timeoutMs = options.timeoutMs ?? 10_000;
  for (let redirects = 0; redirects <= maxRedirects; redirects += 1) {
    const scheme = current.protocol.replace(":", "");
    if (options.allowedSchemes.indexOf(scheme) === -1) {
      throw new SafeHttpError("DISALLOWED_SCHEME", "This source uses a disallowed scheme.");
    }
    validateAllowedHost(current, options.allowedHosts);
    const address = await resolveChecked(current, options);
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    let response: SafeHttpResponse;
    try {
      response = await (options.transport ?? defaultTransport)({
        url: current,
        address,
        method,
        headers,
        signal: controller.signal,
      });
      const body = await readBody(response, options.maxBytes);
      if (response.status >= 300 && response.status < 400) {
        const location = redirectLocation(response);
        if (!location || redirects === maxRedirects) {
          throw new SafeHttpError("TOO_MANY_REDIRECTS", "The source redirected too many times.");
        }
        let next: URL;
        try {
          next = new URL(location, current);
        } catch {
          throw new SafeHttpError("INVALID_URL", "The source returned an invalid redirect.");
        }
        headers = crossOriginHeaders(headers, current, next);
        if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === "POST")) {
          method = "GET";
        }
        current = next;
        continue;
      }
      if (response.status < 200 || response.status >= 300) {
        throw new SafeHttpError("HTTP_ERROR", `The source returned HTTP ${response.status}.`);
      }
      const contentType = response.headers["content-type"];
      return {
        text: new TextDecoder().decode(body),
        url: current.toString(),
        status: response.status,
        contentType: Array.isArray(contentType) ? contentType[0] ?? null : contentType ?? null,
      };
    } catch (error) {
      if (error instanceof SafeHttpError) throw error;
      if (timedOut || isAbortError(error)) {
        throw new SafeHttpError("TIMEOUT", "The source did not respond in time.");
      }
      throw new SafeHttpError("INVALID_RESPONSE", "The source could not be read.");
    } finally {
      clearTimeout(timer);
    }
  }
  throw new SafeHttpError("TOO_MANY_REDIRECTS", "The source redirected too many times.");
}

export async function safeFetch(
  url: URL,
  options: SafeHttpOptions & { method?: string; headers?: Record<string, string> },
): Promise<string> {
  return (await safeFetchDetailed(url, options)).text;
}
