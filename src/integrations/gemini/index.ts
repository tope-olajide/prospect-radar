import { z } from "zod";
import {
  discoverConnector,
  validateOperation,
  type DiscoveredConnector,
} from "@/integrations/gateway";

export interface ExtractedFact {
  type: string;
  key: string;
  value: unknown;
  confidence: number;
}

const extractedFactSchema = z.object({
  type: z.enum(["summary", "skill", "service", "goal", "experience", "education", "rate", "availability"]),
  key: z.string().trim().min(1).max(80),
  value: z.union([
    z.string().trim().min(1).max(1000),
    z.array(z.string().trim().min(1).max(200)).max(30),
  ]),
  confidence: z.number().min(0).max(1),
});

const extractionPayloadSchema = z.object({
  facts: z.array(extractedFactSchema).max(20),
});

const generationTextSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z.object({
          parts: z.array(z.object({ text: z.string() })).min(1),
        }),
      }),
    )
    .min(1),
});

export class ProfileExtractionError extends Error {
  constructor(
    public readonly code:
      | "CONSENT_REQUIRED"
      | "MODEL_UNAVAILABLE"
      | "MODEL_OUTPUT_INVALID",
    message: string,
  ) {
    super(message);
    this.name = "ProfileExtractionError";
  }
}

export interface GeminiRequest {
  model: string;
  prompt: string;
}

export interface GeminiTransport {
  generate(connector: DiscoveredConnector, request: GeminiRequest): Promise<unknown>;
}

export function redactProfessionalText(text: string): string {
  return text
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email]")
    .replace(/\bhttps?:\/\/[^\s]+/gi, "[link]")
    .replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, "[phone]")
    .replace(/\s+/g, " ")
    .trim();
}

const PROMPT = [
  "Extract a concise professional profile from the description below.",
  "Return only JSON in the form {\"facts\":[{\"type\",\"key\",\"value\",\"confidence\"}]}.",
  "Allowed types: summary, skill, service, goal, experience, education, rate, availability.",
  "Use only facts explicitly stated or directly implied. Never invent employers, dates, metrics or claims.",
  "Do not include contact details, credentials or sensitive personal data.",
  "Confidence is a number from 0 to 1.",
  "",
  "DESCRIPTION:",
].join("\n");

function readModelText(raw: unknown): string {
  const parsed = generationTextSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ProfileExtractionError("MODEL_OUTPUT_INVALID", "The model returned an unexpected response shape.");
  }
  return parsed.data.candidates[0].content.parts.map((part) => part.text).join("");
}

function parseFacts(raw: unknown): ExtractedFact[] {
  const text = readModelText(raw).trim();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ProfileExtractionError("MODEL_OUTPUT_INVALID", "The model did not return valid JSON.");
  }
  const parsed = extractionPayloadSchema.safeParse(json);
  if (!parsed.success) {
    throw new ProfileExtractionError("MODEL_OUTPUT_INVALID", "The model output did not match the profile fact contract.");
  }
  return parsed.data.facts;
}

function hasSafeRelativePath(value: string): boolean {
  if (!value || value.startsWith("/") || value.includes("..") || value.includes("://")) return false;
  return /^[A-Za-z0-9_./-]+$/.test(value);
}

/**
 * The gateway injects provider credentials. We only call it when the connector
 * is discovered as connected, the operation is allowlisted, and an operator
 * has supplied the exact route suffix from the connector's usage snippet.
 * Without that verified route the operation stays unavailable; manual profile
 * entry remains available.
 */
export function createGatewayGeminiTransport(
  fetchImpl: typeof fetch = fetch,
): GeminiTransport {
  return {
    async generate(connector, request) {
      const routeSuffix = process.env.PROSPECT_RADAR_GEMINI_GENERATE_PATH;
      if (!connector.baseUrl || !routeSuffix || !hasSafeRelativePath(routeSuffix)) {
        throw new ProfileExtractionError(
          "MODEL_UNAVAILABLE",
          "No verified Gemini gateway route is configured.",
        );
      }
      const base = connector.baseUrl.replace(/\/+$/, "");
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25_000);
      try {
        const response = await fetchImpl(`${base}/${routeSuffix}`, {
          method: "POST",
          redirect: "error",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: request.model,
            contents: [{ role: "user", parts: [{ text: request.prompt }] }],
            generationConfig: { responseMimeType: "application/json" },
          }),
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new ProfileExtractionError(
            "MODEL_UNAVAILABLE",
            "The Gemini connector did not complete the request.",
          );
        }
        return await response.json();
      } catch (error) {
        if (error instanceof ProfileExtractionError) throw error;
        throw new ProfileExtractionError(
          "MODEL_UNAVAILABLE",
          "The Gemini connector is not reachable right now.",
        );
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export async function extractProfileFacts(options: {
  description: string;
  consent: boolean;
  model?: string;
  transport?: GeminiTransport | null;
  discover?: () => Promise<DiscoveredConnector>;
}): Promise<ExtractedFact[]> {
  if (!options.consent) {
    throw new ProfileExtractionError(
      "CONSENT_REQUIRED",
      "Allow data processing before sending profile text to the model.",
    );
  }
  const description = options.description.trim();
  if (!description) return [];

  const model = options.model ?? process.env.PROSPECT_RADAR_GEMINI_MODEL;
  if (!model) {
    throw new ProfileExtractionError(
      "MODEL_UNAVAILABLE",
      "No free-eligible Gemini model is configured. You can enter facts manually.",
    );
  }

  let connector: DiscoveredConnector;
  try {
    connector = await (options.discover ?? (() => discoverConnector("gemini")))();
  } catch {
    throw new ProfileExtractionError(
      "MODEL_UNAVAILABLE",
      "Gemini connector discovery is unavailable. You can enter facts manually.",
    );
  }
  if (!validateOperation(connector, "generate")) {
    throw new ProfileExtractionError(
      "MODEL_UNAVAILABLE",
      "The Gemini connector is not connected for profile extraction. You can enter facts manually.",
    );
  }

  const transport = options.transport === undefined ? createGatewayGeminiTransport() : options.transport;
  if (!transport) {
    throw new ProfileExtractionError(
      "MODEL_UNAVAILABLE",
      "No verified Gemini transport is available. You can enter facts manually.",
    );
  }

  const safeDescription = redactProfessionalText(description);
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let raw: unknown;
    try {
      raw = await transport.generate(connector, {
        model,
        prompt: `${PROMPT}\n${safeDescription}`,
      });
      return parseFacts(raw);
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError instanceof ProfileExtractionError) throw lastError;
  throw new ProfileExtractionError(
    "MODEL_UNAVAILABLE",
    "The Gemini connector did not return a valid profile. You can enter facts manually.",
  );
}

/**
 * Legacy deterministic helper retained for callers that only need the
 * contract. It is not used by production routes and never replaces connector
 * extraction.
 */
export function extractProfile(text: string, consentGranted: boolean, modelAvailable: boolean): { facts: ExtractedFact[] } {
  if (!consentGranted) throw new ProfileExtractionError("CONSENT_REQUIRED", "Data-processing consent required");
  if (!modelAvailable) throw new ProfileExtractionError("MODEL_UNAVAILABLE", "Model unavailable");
  const description = text.trim();
  return {
    facts: description
      ? [{ type: "summary", key: "profile_text", value: description, confidence: 0.5 }]
      : [],
  };
}
