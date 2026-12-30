import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import {
  AgentRunError,
  approveAgentRun,
  rejectAgentRun,
  requestAgentControl,
} from "@/agent/runtime";

export const dynamic = "force-dynamic";

const schema = z.object({
  action: z.enum(["approve", "reject", "pause", "resume", "cancel", "retry"]),
}).strict();

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to control a run.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Choose a valid run action.");
  const { id } = await params;
  try {
    const { action } = parsed.data;
    const run =
      action === "approve"
        ? approveAgentRun(resolved.sqlite, resolved.workspaceId, id)
        : action === "reject"
          ? rejectAgentRun(resolved.sqlite, resolved.workspaceId, id)
          : requestAgentControl(resolved.sqlite, resolved.workspaceId, id, action);
    return apiJson({ run });
  } catch (error) {
    if (error instanceof AgentRunError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
}
