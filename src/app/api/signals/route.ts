import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { createBusinessSignal, listSignals } from "@/modules/signals";

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view business signals.");
  const opportunityId = new URL(request.url).searchParams.get("opportunityId")?.trim() || undefined;
  return apiJson({ items: listSignals(resolved.sqlite, resolved.workspaceId, opportunityId) });
}

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to record a business signal.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return apiError(422, "INVALID_INPUT", "Check the signal and try again.");
  if (body.kind !== "direct_request" && body.kind !== "inferred_need") {
    return apiError(422, "INVALID_SIGNAL", "A signal must be a direct request or an inferred need.");
  }
  const opportunityId = typeof body.opportunityId === "string" ? body.opportunityId : "";
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const excerpt = typeof body.excerpt === "string" ? body.excerpt.trim() : "";
  const sourceUrl = typeof body.sourceUrl === "string" ? body.sourceUrl : "";
  if (!opportunityId || !title || !excerpt || !sourceUrl) {
    return apiError(422, "INVALID_INPUT", "A signal needs an opportunity, title, excerpt and source URL.");
  }
  try {
    const signal = createBusinessSignal(resolved.sqlite, resolved.workspaceId, {
      opportunityId,
      kind: body.kind,
      title,
      excerpt,
      sourceUrl,
      contact:
        body.contact && typeof body.contact === "object"
          ? (body.contact as { name?: string; role?: string; sourceUrl?: string })
          : null,
      serviceFit: Array.isArray(body.serviceFit)
        ? body.serviceFit.filter((item): item is string => typeof item === "string")
        : [],
      discoveryQuestion: typeof body.discoveryQuestion === "string" ? body.discoveryQuestion : null,
    });
    return apiJson({ signal }, 201);
  } catch {
    return apiError(422, "INVALID_SIGNAL", "The signal could not be recorded from that source.");
  }
}
