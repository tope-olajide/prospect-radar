import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { NotificationValidationError } from "@/modules/notifications/settings";
import { getNotificationOverview, updateNotificationPreferences } from "@/modules/notifications/service";

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHORIZED", "Sign in to manage notifications.");
  return apiJson(getNotificationOverview(resolved.sqlite, resolved.workspaceId));
}

export async function PUT(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHORIZED", "Sign in to manage notifications.");
  if (!validateMutationCsrf(request)) return apiError(403, "CSRF_INVALID", "This request could not be verified.");
  let body: Record<string, unknown>;
  try {
    const parsed = (await request.json()) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    body = parsed as Record<string, unknown>;
  } catch {
    return apiError(400, "INVALID_BODY", "Send notification preferences as JSON.");
  }
  try {
    const settings = updateNotificationPreferences(resolved.sqlite, resolved.workspaceId, body);
    return apiJson({
      settings: getNotificationOverview(resolved.sqlite, resolved.workspaceId).settings,
      saved: true,
      consent: settings.consent,
    });
  } catch (error) {
    if (error instanceof NotificationValidationError) {
      return apiError(422, error.code, error.message);
    }
    return apiError(500, "NOTIFICATION_SAVE_FAILED", "Notification preferences could not be saved.");
  }
}
