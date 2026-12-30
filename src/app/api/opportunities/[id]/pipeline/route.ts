import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import {
  PipelineError,
  ensurePipeline,
  requiresConfirmation,
  transitionStage,
} from "@/modules/pipelines";
import {
  FollowupError,
  listContacts,
  listFollowups,
  listTimeline,
  suggestFollowupTiming,
} from "@/modules/followups";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    expectedVersion: z.number().int().positive(),
    toStage: z.string().trim().min(1).max(80),
    confirmation: z
      .object({
        confirmedAt: z.string().trim().min(1),
        source: z.string().trim().min(1).max(300),
      })
      .nullable()
      .optional(),
  })
  .strict();

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view this opportunity.");
  const { id } = await params;
  try {
    const pipeline = ensurePipeline(resolved.sqlite, resolved.workspaceId, id);
    return apiJson({
      pipeline,
      timeline: listTimeline(resolved.sqlite, resolved.workspaceId, id),
      followups: listFollowups(resolved.sqlite, resolved.workspaceId, id),
      contacts: listContacts(resolved.sqlite, resolved.workspaceId, id),
      suggestion: suggestFollowupTiming(resolved.sqlite, resolved.workspaceId, id),
    });
  } catch (error) {
    if (error instanceof PipelineError || error instanceof FollowupError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to update the pipeline.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Check the stage and confirmation details.");
  const { id } = await params;
  try {
    const current = ensurePipeline(resolved.sqlite, resolved.workspaceId, id);
    const result = transitionStage(resolved.sqlite, {
      workspaceId: resolved.workspaceId,
      opportunityId: id,
      trackType: current.trackType,
      expectedVersion: parsed.data.expectedVersion,
      toStage: parsed.data.toStage,
      confirmation: parsed.data.confirmation ?? null,
    });
    return apiJson({
      pipeline: result,
      confirmationRequired: requiresConfirmation(result.trackType, parsed.data.toStage),
    });
  } catch (error) {
    if (error instanceof PipelineError || error instanceof FollowupError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
}
