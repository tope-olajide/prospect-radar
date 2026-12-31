import {
  createDirectGeminiTransport,
  createGatewayGeminiTransport,
  DIRECT_GEMINI_BASE_URL,
  type GeminiTransport,
} from "@/integrations/gemini";
import {
  discoverConnector,
  validateOperation,
  type DiscoveredConnector,
} from "@/integrations/gateway";
import { GeminiStageError } from "./errors";

export const GEMINI_CONSENT_POLICY_VERSION = "gemini-profile-v1";
export const GEMINI_CONSENT_POLICY_TEXT =
  "Allow Gemini to process only the profile description I submit to propose profile facts. Email addresses, links and phone numbers are redacted before the request leaves this platform. Withdrawing consent blocks future calls; existing facts remain. Manual entry is always available.";

export interface StagingGeminiRuntime {
  model: string;
  routePath: string;
  connector: DiscoveredConnector;
  transport: GeminiTransport;
  mode: "live" | "test-double";
}

function csv(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function geminiStagingEnabled(): boolean {
  return process.env.GEMINI_STAGING_ENABLED === "true";
}

export function geminiLiveEnabled(): boolean {
  return process.env.GEMINI_STAGING_LIVE_ENABLED === "true";
}

function directGeminiApiKey(): string | null {
  const value = process.env.GEMINI_API_KEY?.trim();
  return value ? value : null;
}

function directGeminiBaseUrl(): string {
  const value = process.env.GEMINI_API_BASE_URL?.trim();
  if (!value) return DIRECT_GEMINI_BASE_URL;
  try {
    const url = new URL(value);
    if (url.protocol === "https:") return value.replace(/\/+$/, "");
  } catch {
    // Fall back to the fixed Google endpoint when the override is invalid.
  }
  return DIRECT_GEMINI_BASE_URL;
}

function isLoopbackPublicUrl(): boolean {
  const value = process.env.STAGE_AUTH_PUBLIC_URL;
  if (!value) return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      (url.hostname === "localhost" || url.hostname === "127.0.0.1")
    );
  } catch {
    return false;
  }
}

export function geminiTestDoubleEnabled(): boolean {
  return (
    process.env.GEMINI_STAGING_TEST_DOUBLE === "true" &&
    (process.env.NODE_ENV === "test" || isLoopbackPublicUrl())
  );
}

export async function getStagingGeminiRuntime(): Promise<StagingGeminiRuntime> {
  if (!geminiStagingEnabled()) {
    throw new GeminiStageError(
      "FEATURE_DISABLED",
      "Model-assisted extraction is disabled. You can add profile facts manually.",
    );
  }

  const model = process.env.PROSPECT_RADAR_GEMINI_MODEL?.trim();
  const routePath = process.env.PROSPECT_RADAR_GEMINI_GENERATE_PATH?.trim();
  const allowedModels = csv(process.env.GEMINI_STAGING_ALLOWED_MODELS);
  const allowedRoutes = csv(process.env.GEMINI_STAGING_ALLOWED_ROUTE_PATHS);
  if (
    !model ||
    !routePath ||
    !allowedModels.includes(model) ||
    !allowedRoutes.includes(routePath)
  ) {
    throw new GeminiStageError(
      "MODEL_UNAVAILABLE",
      "The model and route are not on the operator allowlist. You can add profile facts manually.",
    );
  }

  if (geminiTestDoubleEnabled()) {
    return {
      model,
      routePath,
      mode: "test-double",
      connector: {
        name: "gemini",
        state: "connected",
        baseUrl: "http://127.0.0.1/gemini-test-double",
        allowedOperations: ["generate"],
      },
      transport: createLabeledGeminiTestDouble(),
    };
  }

  if (!geminiLiveEnabled()) {
    throw new GeminiStageError(
      "MODEL_UNAVAILABLE",
      "Live model calls are disabled until a separately approved cap is in place. You can add profile facts manually.",
    );
  }

  const apiKey = directGeminiApiKey();
  if (apiKey) {
    const baseUrl = directGeminiBaseUrl();
    return {
      model,
      routePath,
      mode: "live",
      connector: {
        name: "gemini",
        state: "connected",
        baseUrl,
        allowedOperations: ["generate"],
      },
      transport: createDirectGeminiTransport({ apiKey, baseUrl }),
    };
  }

  let connector: DiscoveredConnector;
  try {
    connector = await discoverConnector("gemini");
  } catch {
    throw new GeminiStageError(
      "MODEL_UNAVAILABLE",
      "The Gemini connector is unavailable. You can add profile facts manually.",
      true,
    );
  }
  if (!validateOperation(connector, "generate")) {
    throw new GeminiStageError(
      "MODEL_UNAVAILABLE",
      "The Gemini connector is not approved for generation. You can add profile facts manually.",
    );
  }
  return {
    model,
    routePath,
    mode: "live",
    connector,
    transport: createGatewayGeminiTransport(),
  };
}

export function createLabeledGeminiTestDouble(): GeminiTransport {
  return {
    async generate(connector, request) {
      if (!connector.allowedOperations.includes("generate")) {
        throw new Error("Test-double connector does not allow generate");
      }
      return {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    facts: [
                      {
                        type: "summary",
                        key: "profile_summary",
                        value: "Model-assisted test-double profile summary.",
                        confidence: 0.81,
                      },
                      {
                        type: "skill",
                        key: "model_extracted_skill",
                        value: ["Profile analysis"],
                        confidence: 0.78,
                      },
                    ],
                  }),
                },
              ],
            },
          },
        ],
        usageMetadata: {
          promptTokenCount: 24,
          candidatesTokenCount: 18,
          totalTokenCount: 42,
          model: request.model,
        },
      };
    },
  };
}
