import { apiError, apiJson } from "@/lib/api-response";
import { getDatabase } from "@/lib/db";
import { NotificationValidationError } from "@/modules/notifications/settings";
import { confirmVerificationEmail, publicNotificationSettings } from "@/modules/notifications/service";

export async function POST(request: Request) {
  let token = "";
  try {
    const body = (await request.json()) as { token?: unknown };
    token = typeof body.token === "string" ? body.token : "";
  } catch {
    return apiError(400, "INVALID_BODY", "Send the confirmation as JSON.");
  }
  if (!token || token.length > 200) {
    return apiError(400, "TOKEN_REQUIRED", "This verification link is incomplete.");
  }
  const { sqlite } = getDatabase();
  try {
    const settings = confirmVerificationEmail(sqlite, token);
    return apiJson({
      verified: true,
      email: publicNotificationSettings(settings).email,
      alertsEnabled: settings.consent,
      message: "Email address verified. Opportunity alerts remain off until you choose to enable them.",
    });
  } catch (error) {
    if (error instanceof NotificationValidationError) {
      return apiError(410, error.code, error.message);
    }
    return apiError(500, "VERIFICATION_FAILED", "The address could not be verified.");
  }
}
