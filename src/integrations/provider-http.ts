import { validateOperation, type DiscoveredConnector } from "@/integrations/gateway";
import {
  ProviderError,
  type GatewayRequest,
  type GatewaySend,
} from "@/integrations/provider-types";

const MAX_GATEWAY_BYTES = 4 * 1024 * 1024;

export function createGatewaySend(
  route: DiscoveredConnector & { baseUrl: string },
  fetcher: typeof fetch = fetch,
  options: { timeoutMs?: number } = {},
): GatewaySend {
  return async (request: GatewayRequest): Promise<unknown> => {
    if (!validateOperation(route, request.operation)) {
      throw new ProviderError("OPERATION_NOT_ALLOWED", "This provider operation is not allowed.");
    }
    const url = new URL(request.path, route.baseUrl.endsWith("/") ? route.baseUrl : `${route.baseUrl}/`);
    for (const [key, value] of Object.entries(request.query ?? {})) {
      url.searchParams.set(key, value);
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 20_000);
    try {
      const response = await fetcher(url, {
        method: request.method,
        headers: {
          Accept: "application/json",
          ...(request.body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(request.idempotencyKey ? { "Idempotency-Key": request.idempotencyKey } : {}),
        },
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
        redirect: "manual",
        signal: controller.signal,
      });
      if (response.status === 401 || response.status === 403) {
        throw new ProviderError("AUTHENTICATION_FAILED", "The provider did not authorize this request.");
      }
      if (response.status === 429) {
        throw new ProviderError("RATE_LIMITED", "The provider rate limit was reached.");
      }
      if (!response.ok) {
        throw new ProviderError("PROVIDER_UNAVAILABLE", `The provider returned HTTP ${response.status}.`);
      }
      const text = await response.text();
      if (Buffer.byteLength(text) > MAX_GATEWAY_BYTES) {
        throw new ProviderError("INVALID_RESPONSE", "The provider response was too large.");
      }
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new ProviderError("INVALID_RESPONSE", "The provider returned an unreadable response.");
      }
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      if (controller.signal.aborted) {
        throw new ProviderError("TIMEOUT", "The provider did not respond in time.");
      }
      throw new ProviderError("PROVIDER_UNAVAILABLE", "The provider could not be reached.");
    } finally {
      clearTimeout(timeout);
    }
  };
}

export function redactQueryCredentials(input: string): string {
  try {
    const url = new URL(input, "https://redacted.invalid");
    for (const key of ["api_key", "apikey", "key", "token", "access_token", "secret"]) {
      if (url.searchParams.has(key)) url.searchParams.set(key, "[redacted]");
    }
    return input.startsWith("http") ? url.toString() : `${url.pathname}${url.search}`;
  } catch {
    return input.replace(
      /([?&](?:api_key|apikey|key|token|access_token|secret)=)[^&#\s]+/gi,
      "$1[redacted]",
    );
  }
}

export function safeProviderMessage(error: unknown): string {
  if (error instanceof ProviderError) return error.message;
  return "The provider request failed.";
}
