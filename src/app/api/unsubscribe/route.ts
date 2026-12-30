import { apiError, apiJson } from "@/lib/api-response";
import { getDatabase } from "@/lib/db";
import { NotificationValidationError } from "@/modules/notifications/settings";
import { previewUnsubscribeToken, unsubscribeWithToken } from "@/modules/notifications/service";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  if (!token || token.length > 200) {
    return apiError(400, "TOKEN_REQUIRED", "This unsubscribe link is incomplete.");
  }
  const { sqlite } = getDatabase();
  const preview = previewUnsubscribeToken(sqlite, token);
  if (!preview.valid) {
    return apiError(410, "TOKEN_INVALID", "This unsubscribe link is invalid or has expired.");
  }
  return apiJson({ valid: true, emailsEnabled: preview.consent });
}

export async function POST(request: Request) {
  let token = "";
  try {
    const body = (await request.json()) as { token?: unknown; action?: unknown };
    if (body.action !== "unsubscribe") {
      return apiError(422, "ACTION_REQUIRED", "Confirm that you want to turn off opportunity emails.");
    }
    token = typeof body.token === "string" ? body.token : "";
  } catch {
    return apiError(400, "INVALID_BODY", "Send the unsubscribe confirmation as JSON.");
  }
  if (!token || token.length > 200) {
    return apiError(400, "TOKEN_REQUIRED", "This unsubscribe link is incomplete.");
  }
  const { sqlite } = getDatabase();
  try {
    const result = unsubscribeWithToken(sqlite, token);
    return apiJson({
      unsubscribed: true,
      canceledPending: result.canceled,
      message: "Opportunity emails are off. In-app Radar remains available.",
    });
  } catch (error) {
    if (error instanceof NotificationValidationError) {
      return apiError(410, error.code, error.message);
    }
    return apiError(500, "UNSUBSCRIBE_FAILED", "The request could not be completed.");
  }
}
