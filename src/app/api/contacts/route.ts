import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import {
  FollowupError,
  createContact,
  listContacts,
} from "@/modules/followups";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    opportunityId: z.string().trim().min(1).max(200),
    name: z.string().trim().min(1).max(200),
    email: z.string().trim().email().max(320).nullable().optional(),
  })
  .strict();

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view contacts.");
  const opportunityId = new URL(request.url).searchParams.get("opportunityId");
  if (!opportunityId) return apiError(422, "OPPORTUNITY_REQUIRED", "Choose an opportunity.");
  try {
    return apiJson({
      contacts: listContacts(resolved.sqlite, resolved.workspaceId, opportunityId),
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
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to add a contact.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Check the contact name and email.");
  try {
    const contact = createContact(resolved.sqlite, {
      workspaceId: resolved.workspaceId,
      opportunityId: parsed.data.opportunityId,
      name: parsed.data.name,
      email: parsed.data.email,
    });
    return apiJson({ contact }, 201);
  } catch (error) {
    if (error instanceof FollowupError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
}
