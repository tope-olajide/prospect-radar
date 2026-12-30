import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { FollowupError, setContactDoNotContact } from "@/modules/followups";

export const dynamic = "force-dynamic";

const schema = z.object({ doNotContact: z.boolean() }).strict();

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to update this contact.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Choose whether this contact can be contacted.");
  const { id } = await params;
  try {
    const contact = setContactDoNotContact(resolved.sqlite, {
      workspaceId: resolved.workspaceId,
      contactId: id,
      doNotContact: parsed.data.doNotContact,
    });
    return apiJson({ contact });
  } catch (error) {
    if (error instanceof FollowupError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
}
