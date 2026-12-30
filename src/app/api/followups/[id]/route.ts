import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { FollowupError, updateFollowup } from "@/modules/followups";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    action: z.enum(["reschedule", "complete", "dismiss"]),
    dueAt: z.string().trim().min(1).optional(),
    timezone: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to update this follow-up.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Check the follow-up action.");
  const { id } = await params;
  try {
    const followup = updateFollowup(resolved.sqlite, {
      workspaceId: resolved.workspaceId,
      id,
      action: parsed.data.action,
      dueAt: parsed.data.dueAt,
      timezone: parsed.data.timezone,
    });
    return apiJson({ followup });
  } catch (error) {
    if (error instanceof FollowupError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
}
