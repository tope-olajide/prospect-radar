import { apiError } from "@/lib/api-response";
import { BoxGatewayError } from "@/integrations/box";
import type { BoxConsent } from "@/modules/box";

export function safeBoxConsent(consent: BoxConsent | null): BoxConsent | null {
  return consent;
}

export function boxGatewayApiError(error: BoxGatewayError) {
  const status =
    error.code === "BOX_REAUTH"
      ? 409
      : error.code === "BOX_RESTRICTED"
        ? 403
        : error.code === "BOX_NOT_FOUND"
          ? 404
          : error.code === "BOX_RETRYABLE"
            ? 503
            : error.code === "BOX_TOO_LARGE"
              ? 413
              : error.code === "BOX_UNSAFE_PATH"
                ? 400
                : 502;
  return apiError(status, error.code, error.message, { reference: error.reference });
}

export function boxSetupApiError(input: {
  state: string;
  message: string;
  setupUrl?: string;
  manageUrl?: string;
}) {
  return apiError(503, "BOX_NOT_CONNECTED", input.message, {
    connectionState: input.state,
    setupUrl: input.setupUrl,
    manageUrl: input.manageUrl,
  });
}
