import { stageJson } from "@/lib/stage-http";

export type GeminiStageErrorCode =
  | "FEATURE_DISABLED"
  | "CONSENT_REQUIRED"
  | "BUDGET_NOT_CONFIGURED"
  | "BUDGET_EXHAUSTED"
  | "REQUEST_IN_PROGRESS"
  | "REQUEST_TERMINAL"
  | "PROFILE_REQUIRED"
  | "MODEL_UNAVAILABLE"
  | "CANCELLED"
  | "INVALID_OUTPUT";

export class GeminiStageError extends Error {
  constructor(
    public readonly code: GeminiStageErrorCode,
    message: string,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = "GeminiStageError";
  }
}

export function geminiStageErrorResponse(error: unknown) {
  if (error instanceof GeminiStageError) {
    const status =
      error.code === "CONSENT_REQUIRED"
        ? 403
        : error.code === "BUDGET_EXHAUSTED"
          ? 429
          : error.code === "MODEL_UNAVAILABLE"
            ? 503
            : error.code === "INVALID_OUTPUT"
              ? 502
              : 409;
    return stageJson(
      {
        error: error.message,
        code: error.code,
        retryable: error.retryable,
        manualEntryAvailable: true,
      },
      status,
    );
  }
  return stageJson(
    {
      error: "The model-assisted profile extraction could not be completed. Enter facts manually.",
      code: "GEMINI_OPERATION_FAILED",
      retryable: true,
      manualEntryAvailable: true,
    },
    500,
  );
}
