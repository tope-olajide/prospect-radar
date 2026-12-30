import { stageJson } from "@/lib/stage-http";
import { BoxOAuthError } from "@/integrations/box/oauth";
import { TokenKeyringConfigurationError } from "@/modules/security/token-keyring";

/** Safe cross-boundary error mapping; provider details and secrets never leak. */
export function boxStageErrorResponse(error: unknown) {
  if (error instanceof BoxOAuthError) {
    const status =
      error.code === "BOX_OAUTH_DENIED"
        ? 400
        : error.code === "BOX_NOT_FOUND"
          ? 404
          : error.code === "BOX_REAUTH"
            ? 409
            : error.code === "BOX_TOO_LARGE"
              ? 413
              : error.code === "BOX_RETRYABLE"
                ? 503
                : error.code === "BOX_OAUTH_UNAVAILABLE"
                  ? 503
                  : error.code === "BOX_OAUTH_INVALID_RESPONSE"
                    ? 502
                    : 403;
    return stageJson(
      {
        error: error.message,
        code: error.code,
        reference: error.reference,
        retryable: error.retryable,
      },
      status,
    );
  }
  if (error instanceof TokenKeyringConfigurationError) {
    return stageJson(
      {
        error: "Box token encryption is not configured for staging.",
        code: "BOX_OAUTH_UNAVAILABLE",
        retryable: false,
      },
      503,
    );
  }
  return stageJson(
    {
      error: "The Box operation could not be completed.",
      code: "BOX_OPERATION_FAILED",
      retryable: true,
    },
    500,
  );
}
