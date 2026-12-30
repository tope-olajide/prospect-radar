import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import {
  AgentRunError,
  createAgentRun,
  listAgentRuns,
} from "@/agent/runtime";
import { listRuns } from "@/jobs/store";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    trackIds: z.array(z.enum(["career", "client", "project"])).max(3).default([]),
    instruction: z.string().trim().max(1000).optional(),
    budget: z
      .object({
        maxSteps: z.number().int().min(1).max(8).optional(),
        maxMs: z.number().int().min(1000).max(300_000).optional(),
        maxCredits: z.number().int().min(0).max(1000).optional(),
        maxRetries: z.number().int().min(0).max(2).optional(),
      })
      .strict()
      .optional(),
    proposedPlan: z.unknown().optional(),
  })
  .strict();

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view runs.");
  return apiJson({
    runs: listAgentRuns(resolved.sqlite, resolved.workspaceId),
    scanRuns: listRuns(resolved.sqlite, resolved.workspaceId, 5),
  });
}

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to create a plan.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError(422, "INVALID_INPUT", "Choose valid active tracks and a bounded budget.");
  }
  if (parsed.data.proposedPlan !== undefined) {
    return apiError(
      422,
      "PLAN_FROM_SERVER",
      "Plans are built from trusted workspace data and cannot be supplied by the browser.",
    );
  }
  try {
    const run = createAgentRun(resolved.sqlite, {
      workspaceId: resolved.workspaceId,
      trackIds: parsed.data.trackIds,
      instruction: parsed.data.instruction,
      budget: parsed.data.budget,
    });
    return apiJson({ run }, 201);
  } catch (error) {
    if (error instanceof AgentRunError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
}
