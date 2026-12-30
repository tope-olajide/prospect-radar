import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { NotificationValidationError } from "@/modules/notifications/settings";
import { sendControlledTestEmail } from "@/modules/notifications/service";

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHORIZED", "Sign in to send a test email.");
  if (!validateMutationCsrf(request)) return apiError(403, "CSRF_INVALID", "This request could not be verified.");
  let body: Record<string, unknown>;
  try {
    const parsed = (await request.json()) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    body = parsed as Record<string, unknown>;
  } catch {
    return apiError(400, "INVALID_BODY", "Send the test request as JSON.");
  }
  if (body.action !== "send_test") {
    return apiError(422, "ACTION_REQUIRED", "Choose Send test email explicitly.");
  }
  if (["to", "email", "destination", "recipient"].some((key) => key in body)) {
    return apiError(422, "DESTINATION_NOT_ALLOWED", "Test email always uses the stored verified owner address.");
  }
  try {
    const result = await sendControlledTestEmail(resolved.sqlite, resolved.workspaceId);
    if (result.status === "accepted") return apiJson(result, 200);
    if (result.status === "queued") return apiJson(result, 202);
    return apiJson(result, 502);
  } catch (error) {
    if (error instanceof NotificationValidationError) {
      const status = error.code === "QUOTA_EXHAUSTED" ? 429 : 422;
      return apiError(status, error.code, error.message);
    }
    return apiError(500, "TEST_EMAIL_FAILED", "The test email could not be sent.");
  }
}
