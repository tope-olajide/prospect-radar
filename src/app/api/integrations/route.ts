import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import {
  listProviderPolicies,
  PROVIDER_CATALOG,
  providerReadyForUnattended,
} from "@/modules/discovery/settings";
import { usageSnapshot } from "@/integrations/usage";
import { listReadiness } from "@/modules/discovery/readiness";

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view provider settings.");
  const policies = listProviderPolicies(resolved.sqlite, resolved.workspaceId);
  return apiJson({
    providers: policies.map((policy) => {
      const catalog = PROVIDER_CATALOG.find((entry) => entry.provider === policy.provider)!;
      return {
        provider: policy.provider,
        label: catalog.label,
        description: catalog.description,
        setupGuidance: catalog.setupGuidance,
        capabilities: catalog.operations.map((operation) => ({
          operation,
          allowed: policy.allowedOperations.includes(operation),
        })),
        units: catalog.units,
        priority: policy.priority,
        enabled: policy.enabled,
        freeOnly: policy.freeOnly,
        paid: catalog.paid === true,
        verified: policy.verified,
        verifiedAt: policy.verifiedAt,
        expiresAt: policy.expiresAt,
        connectionState: policy.connectionState,
        lastCheckedAt: policy.lastCheckedAt,
        allowedOperations: policy.allowedOperations,
        limits: policy.limits,
        policyRevision: policy.policyRevision,
        ready: providerReadyForUnattended(policy) === null,
        disabledReason: providerReadyForUnattended(policy),
        readiness: listReadiness(resolved.sqlite, resolved.workspaceId, policy.provider),
        usage: Object.fromEntries(
          catalog.units.map((unit) => [
            unit,
            usageSnapshot(resolved.sqlite, resolved.workspaceId, policy.provider, unit),
          ]),
        ),
      };
    }),
  });
}
