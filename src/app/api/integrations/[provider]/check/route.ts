import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { discoverConnector } from "@/integrations/gateway";
import { createGatewaySend } from "@/integrations/provider-http";
import { exaAdapterFactory } from "@/integrations/exa";
import { serpApiAdapterFactory } from "@/integrations/serpapi";
import { firecrawlAdapterFactory } from "@/integrations/firecrawl";
import { tavilyAdapterFactory } from "@/integrations/tavily";
import { geonodeAdapterFactory } from "@/integrations/geonode";
import { hyperbrowserAdapterFactory } from "@/integrations/hyperbrowser";
import { linkupAdapterFactory } from "@/integrations/linkup";
import { browserbaseAdapterFactory } from "@/integrations/browserbase";
import { clayAdapterFactory } from "@/integrations/clay";
import { parallelAdapterFactory } from "@/integrations/parallel";
import type { BudgetGuard } from "@/integrations/provider-types";
import {
  PROVIDER_CATALOG,
  recordProviderCheck,
} from "@/modules/discovery/settings";
import { listReadiness, probeConnectorSearch, recordReadiness } from "@/modules/discovery/readiness";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ provider: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to check a provider.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const { provider } = await params;
  const catalog = PROVIDER_CATALOG.find((entry) => entry.provider === provider);
  if (!catalog) return apiError(404, "PROVIDER_NOT_FOUND", "That provider is not available.");
  if (provider === "publicboards") {
    return apiJson({
      provider,
      connectionState: "direct",
      message: "Public board reads use published endpoints and do not need a credential.",
    });
  }
  const body = (await request.json().catch(() => null)) as { probe?: unknown } | null;
  const connector = await discoverConnector(provider);
  const policy = recordProviderCheck(resolved.sqlite, resolved.workspaceId, provider, {
    connectionState: connector.state,
    allowedOperations: connector.allowedOperations,
  });
  const readinessState =
    connector.state === "connected"
      ? "configured"
      : connector.state === "restricted"
        ? "restricted"
        : "unavailable";
  for (const operation of catalog.operations) {
    recordReadiness(resolved.sqlite, resolved.workspaceId, {
      provider,
      operation,
      state: readinessState,
      detail:
        connector.state === "connected"
          ? "Configured but not live-verified. Run an authorized setup probe."
          : connector.reason ?? "The connector is not available.",
    });
  }
  let probe = null;
  if (body?.probe === true) {
    const factory = (budget: BudgetGuard): {
      search: (
        query: string,
        options?: { maxResults?: number; contextKey?: string },
      ) => Promise<Array<{ url: string; title: string }>>;
    } | null => {
      if (!connector.baseUrl) return null;
      const input = {
        available: true,
        send: createGatewaySend(
          { ...connector, baseUrl: connector.baseUrl } as typeof connector & { baseUrl: string },
        ),
        budget,
      };
      const raw =
        provider === "exa"
          ? exaAdapterFactory(input)
          : provider === "serpapi"
            ? serpApiAdapterFactory(input)
            : provider === "firecrawl"
              ? firecrawlAdapterFactory(input)
              : provider === "tavily"
                ? tavilyAdapterFactory(input)
                : provider === "geonode"
                  ? geonodeAdapterFactory(input)
                  : provider === "hyperbrowser"
                    ? hyperbrowserAdapterFactory(input)
                    : provider === "linkup"
                      ? linkupAdapterFactory(input)
                      : provider === "browserbase"
                        ? browserbaseAdapterFactory(input)
                        : provider === "clay"
                          ? clayAdapterFactory(input)
                          : provider === "parallel"
                            ? parallelAdapterFactory(input)
                            : null;
      if (!raw) return null;
      return {
        search: async (query, options) => {
          const results = await raw.search(query, {
            maxResults: 1,
            contextKey: options?.contextKey,
          } as never);
          return results.map((result) => {
            const item = result as { url?: string; link?: string; title?: string };
            return {
              url: item.url ?? item.link ?? "",
              title: item.title ?? "",
            };
          });
        },
      };
    };
    probe = await probeConnectorSearch(resolved.sqlite, resolved.workspaceId, {
      provider,
      authorized: true,
      permitted: connector.allowedOperations.includes("search"),
      createAdapter: factory,
    });
  }
  return apiJson({
    provider,
    connectionState: connector.state,
    message:
      connector.state === "connected"
        ? body?.probe === true
          ? probe?.state === "verified"
            ? "The authorized live probe completed and recorded usage."
            : "The probe did not verify the provider. Review the readiness detail."
          : "The connector is reachable. Confirm free-only eligibility separately before enabling it."
        : connector.reason ?? "The connector is not available.",
    policy,
    readiness: listReadiness(resolved.sqlite, resolved.workspaceId, provider),
    probe,
  });
}
