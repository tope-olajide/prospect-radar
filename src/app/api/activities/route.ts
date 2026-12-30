import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import {
  FollowupError,
  listTimeline,
  recordActivity,
} from "@/modules/followups";

export const dynamic = "force-dynamic";

const createSchema = z
  .object({
    opportunityId: z.string().trim().min(1).max(200),
    contactId: z.string().trim().min(1).max(200).nullable().optional(),
    type: z.string().trim().min(1).max(80),
    text: z.string().trim().min(1).max(4000),
    sourceAttribution: z.string().trim().min(1).max(300),
    deliveryState: z.enum(["internal", "draft", "sent", "delivered"]).default("internal"),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view activity.");
  const opportunityId = new URL(request.url).searchParams.get("opportunityId");
  if (!opportunityId) return apiError(422, "OPPORTUNITY_REQUIRED", "Choose an opportunity.");
  try {
    return apiJson({
      activities: listTimeline(resolved.sqlite, resolved.workspaceId, opportunityId),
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
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to record activity.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError(
      422,
      "INVALID_INPUT",
      "Record the activity with an explicit source and delivery state.",
    );
  }
  try {
    const id = recordActivity(resolved.sqlite, {
      workspaceId: resolved.workspaceId,
      opportunityId: parsed.data.opportunityId,
      contactId: parsed.data.contactId ?? null,
      type: parsed.data.type,
      text: parsed.data.text,
      sourceAttribution: parsed.data.sourceAttribution,
      deliveryState: parsed.data.deliveryState,
      metadata: parsed.data.metadata,
      actorSource: "owner",
    });
    return apiJson({ id }, 201);
  } catch (error) {
    if (error instanceof FollowupError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
}
