import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { discoverConnector } from "@/integrations/gateway";
import {
  PROVIDER_CATALOG,
  recordProviderCheck,
} from "@/modules/discovery/settings";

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
  const connector = await discoverConnector(provider);
  const policy = recordProviderCheck(resolved.sqlite, resolved.workspaceId, provider, {
    connectionState: connector.state,
    allowedOperations: connector.allowedOperations,
  });
  return apiJson({
    provider,
    connectionState: connector.state,
    message:
      connector.state === "connected"
        ? "The connector is reachable. Confirm free-only eligibility separately before enabling it."
        : connector.reason ?? "The connector is not available.",
    policy,
  });
}
