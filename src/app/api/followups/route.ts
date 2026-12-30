import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import {
  FollowupError,
  createFollowup,
  listFollowups,
} from "@/modules/followups";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    opportunityId: z.string().trim().min(1).max(200),
    contactId: z.string().trim().min(1).max(200).nullable().optional(),
    dueAt: z.string().trim().min(1),
    timezone: z.string().trim().min(1).max(100).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view follow-ups.");
  const opportunityId = new URL(request.url).searchParams.get("opportunityId") ?? undefined;
  try {
    return apiJson({
      followups: listFollowups(resolved.sqlite, resolved.workspaceId, opportunityId),
    });
  } catch (error) {
    if (error instanceof FollowupError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
}

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to schedule a follow-up.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError(422, "INVALID_INPUT", "Check the follow-up date and reason.");
  }
  try {
    const followup = createFollowup(resolved.sqlite, {
      workspaceId: resolved.workspaceId,
      opportunityId: parsed.data.opportunityId,
      contactId: parsed.data.contactId ?? null,
      dueAt: parsed.data.dueAt,
      timezone: parsed.data.timezone,
      reason: parsed.data.reason,
    });
    return apiJson({ followup }, 201);
  } catch (error) {
    if (error instanceof FollowupError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
}
