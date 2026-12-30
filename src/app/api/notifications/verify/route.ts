import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { NotificationValidationError } from "@/modules/notifications/settings";
import { requestVerificationEmail } from "@/modules/notifications/service";

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHORIZED", "Sign in to verify an email address.");
  if (!validateMutationCsrf(request)) return apiError(403, "CSRF_INVALID", "This request could not be verified.");
  let body: Record<string, unknown>;
  try {
    const parsed = (await request.json()) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    body = parsed as Record<string, unknown>;
  } catch {
    return apiError(400, "INVALID_BODY", "Send a verification request as JSON.");
  }
  if (body.action !== "verify") {
    return apiError(422, "ACTION_REQUIRED", "Choose Verify address explicitly.");
  }
  try {
    const result = requestVerificationEmail(resolved.sqlite, resolved.workspaceId, body.email);
    return apiJson(
      {
        addressStatus: result.settings.addressStatus,
        addressChanged: result.addressChanged,
        verificationQueued: true,
        message: "A verification email is queued. Confirm the link to verify this address.",
      },
      202,
    );
  } catch (error) {
    if (error instanceof NotificationValidationError) {
      const status = error.code === "RATE_LIMITED" ? 429 : 422;
      return apiError(status, error.code, error.message);
    }
    return apiError(500, "VERIFICATION_REQUEST_FAILED", "The verification email could not be queued.");
  }
}
