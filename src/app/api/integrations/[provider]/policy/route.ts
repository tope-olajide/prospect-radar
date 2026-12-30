import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import {
  getProviderPolicy,
  PROVIDER_CATALOG,
  upsertProviderPolicy,
  validateProviderSettings,
  type UnitLimit,
} from "@/modules/discovery/settings";

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ provider: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to change provider settings.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const { provider } = await params;
  const catalog = PROVIDER_CATALOG.find((entry) => entry.provider === provider);
  if (!catalog) return apiError(404, "PROVIDER_NOT_FOUND", "That provider is not available.");
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return apiError(422, "INVALID_INPUT", "Check the provider settings and try again.");
  const paidProvider = catalog.paid === true;
  if (body.enabled === true && body.verified !== true) {
    return apiError(
      422,
      "VERIFICATION_REQUIRED",
      paidProvider
        ? "Confirm the sender readiness and budget before enabling this provider."
        : "Verify free-only eligibility before enabling this provider.",
    );
  }
  if (!paidProvider && body.freeOnly === false) {
    return apiError(422, "PAID_NOT_SUPPORTED", "Paid overages are not supported.");
  }
  const allowedOperations = Array.isArray(body.allowedOperations)
    ? body.allowedOperations.filter((operation): operation is string => typeof operation === "string")
    : undefined;
  const limits: Record<string, UnitLimit> = {};
  if (body.limits && typeof body.limits === "object") {
    for (const [unit, raw] of Object.entries(body.limits as Record<string, unknown>)) {
      if (!raw || typeof raw !== "object") continue;
      const input = raw as Record<string, unknown>;
      const limit: UnitLimit = {};
      for (const key of ["allowance", "monthly", "daily", "hourly", "perRun", "safetyReserve"]) {
        if (input[key] !== undefined) {
          if (typeof input[key] !== "number") {
            return apiError(422, "INVALID_INPUT", "Budgets must be numbers.");
          }
          limit[key as keyof UnitLimit] = input[key];
        }
      }
      limits[unit] = limit;
    }
  }
  const priority = body.priority === undefined ? getProviderPolicy(resolved.sqlite, resolved.workspaceId, provider)?.priority ?? catalog.priority : body.priority;
  if (typeof priority !== "number") return apiError(422, "INVALID_INPUT", "Priority must be a number.");
  const expiresAt =
    typeof body.expiresAt === "string" && body.expiresAt.trim() ? body.expiresAt : null;
  const errors = validateProviderSettings({
    provider,
    priority,
    enabled: body.enabled === true,
    freeOnly: paidProvider ? false : true,
    verified: body.verified === true,
    allowedOperations,
    limits,
    expiresAt,
  });
  if (errors.length > 0) return apiError(422, "INVALID_INPUT", errors[0]);
  try {
    const policy = upsertProviderPolicy(resolved.sqlite, resolved.workspaceId, provider, {
      enabled: body.enabled === true,
      priority,
      freeOnly: paidProvider ? false : true,
      verified: body.verified === true,
      allowedOperations,
      limits,
      expiresAt,
    });
    return apiJson({ provider: policy });
  } catch {
    return apiError(500, "PROVIDER_POLICY_FAILED", "The provider settings could not be saved.");
  }
}
