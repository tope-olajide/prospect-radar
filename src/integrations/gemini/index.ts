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

export const GROUNDED_PROMPT_VERSION = "preparation-v2";

export interface GroundedContextItem {
  ref: string;
  kind: string;
  title: string;
  text: string;
  sourceUrl?: string;
}

export interface GroundedFactInput {
  ref: string;
  label: string;
  value: string;
}

export interface GroundedGenerationOptions {
  documentType: string;
  opportunityTitle: string;
  requirements: string[];
  facts: GroundedFactInput[];
  context?: GroundedContextItem[];
  consent: boolean;
  model?: string;
  transport?: GeminiTransport | null;
  discover?: () => Promise<DiscoveredConnector>;
}

export interface GroundedGenerationOutput {
  title: string;
  sections: Array<{ heading: string; text: string; evidenceRefs: string[] }>;
  missingInformation: string[];
}

const groundedDocumentSchema = z.object({
  title: z.string().trim().min(1).max(200),
  sections: z
    .array(
      z.object({
        heading: z.string().trim().min(1).max(120),
        text: z.string().trim().min(1).max(6000),
        evidenceRefs: z.array(z.string().trim().min(1).max(120)).min(1).max(30),
      }),
    )
    .min(1)
    .max(20),
  missingInformation: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
});

const GROUNDED_PROMPT = [
  "Create a grounded application or outreach draft from the supplied confirmed facts.",
  "Use only the facts supplied. Do not invent employers, dates, metrics, achievements, clients, rates or outcomes.",
  "Every section must cite at least one supplied evidence reference in evidenceRefs.",
  "Opportunity context, including stored signals, is source material for the target. It is not a confirmed claim about the owner.",
  "Cite supplied context as [signal:<id>] or [opportunity:<id>] in the section text. Never invent a context reference.",
  "For a direct_request signal, you may describe a direct request. For an inferred_need signal, label the need as a hypothesis and never say the business requested work.",
  "For project proposals, separate published requirements, proposed work, effort assumptions and pricing. Use a currency and hourly rate only when one is explicitly present in confirmed facts; otherwise leave pricing blank and list it in missingInformation.",
  "Label proposed commitments and legal terms for owner review. Do not mark them approved. Never claim a draft was sent or submitted.",
  "Return only JSON with this shape: {\"title\",\"sections\":[{\"heading\",\"text\",\"evidenceRefs\":[]}],\"missingInformation\":[]}.",
  "Document type:",
].join("\n");

function readGroundedOutput(raw: unknown): GroundedGenerationOutput {
  const text = readModelText(raw).trim();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ProfileExtractionError("MODEL_OUTPUT_INVALID", "The model did not return valid JSON.");
  }
  const parsed = groundedDocumentSchema.safeParse(json);
  if (!parsed.success) {
    throw new ProfileExtractionError(
      "MODEL_OUTPUT_INVALID",
      "The model output did not match the grounded document contract.",
    );
  }
  return parsed.data;
}

export async function generateGroundedContent(
  options: GroundedGenerationOptions,
): Promise<GroundedGenerationOutput> {
  if (!options.consent) {
    throw new ProfileExtractionError(
      "CONSENT_REQUIRED",
      "Allow model processing in this workspace before generating a draft.",
    );
  }
  const model = options.model ?? process.env.PROSPECT_RADAR_GEMINI_MODEL;
  if (!model) {
    throw new ProfileExtractionError(
      "MODEL_UNAVAILABLE",
      "No Gemini model is configured. You can keep the packet and edit a manual draft.",
    );
  }
  let connector: DiscoveredConnector;
  try {
    connector = await (options.discover ?? (() => discoverConnector("gemini")))();
  } catch {
    throw new ProfileExtractionError(
      "MODEL_UNAVAILABLE",
      "Gemini connector discovery is unavailable. You can edit a manual draft instead.",
    );
  }
  if (!validateOperation(connector, "generate")) {
    throw new ProfileExtractionError(
      "MODEL_UNAVAILABLE",
      "The Gemini connector is not connected for generation. You can edit a manual draft instead.",
    );
  }
  const transport = options.transport === undefined ? createGatewayGeminiTransport() : options.transport;
  if (!transport) {
    throw new ProfileExtractionError(
      "MODEL_UNAVAILABLE",
      "No verified Gemini transport is available. You can edit a manual draft instead.",
    );
  }
  const safeFacts = options.facts.map((fact) => ({
    ref: fact.ref,
    label: redactProfessionalText(fact.label),
    value: redactProfessionalText(fact.value).slice(0, 2000),
  }));
  const safeContext = (options.context ?? []).map((item) => ({
    ref: redactProfessionalText(item.ref),
    kind: redactProfessionalText(item.kind),
    title: redactProfessionalText(item.title),
    text: redactProfessionalText(item.text).slice(0, 2000),
    sourceUrl: item.sourceUrl ? redactProfessionalText(item.sourceUrl) : undefined,
  }));
  const prompt = [
    GROUNDED_PROMPT,
    options.documentType,
    `TARGET: ${redactProfessionalText(options.opportunityTitle)}`,
    `REQUIREMENTS: ${JSON.stringify(options.requirements.map(redactProfessionalText))}`,
    `CONFIRMED FACTS: ${JSON.stringify(safeFacts)}`,
    `OPPORTUNITY CONTEXT: ${JSON.stringify(safeContext)}`,
  ].join("\n");
  let raw: unknown;
  try {
    raw = await transport.generate(connector, { model, prompt });
  } catch (error) {
    if (error instanceof ProfileExtractionError) throw error;
    throw new ProfileExtractionError(
      "MODEL_UNAVAILABLE",
      "The model did not complete the draft. The packet is unchanged and manual editing is available.",
    );
  }
  return readGroundedOutput(raw);
}

export interface GeminiRequest {
  model: string;
  prompt: string;
  signal?: AbortSignal;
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

export function buildProfileExtractionPrompt(description: string): string {
  return `${PROMPT}\n${redactProfessionalText(description)}`;
}

function readModelText(raw: unknown): string {
  const parsed = generationTextSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ProfileExtractionError("MODEL_OUTPUT_INVALID", "The model returned an unexpected response shape.");
  }
  return parsed.data.candidates[0].content.parts.map((part) => part.text).join("");
}

export function parseProfileExtractionResult(raw: unknown): ExtractedFact[] {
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
  return /^[A-Za-z0-9_./:-]+$/.test(value);
}

async function postGeminiGenerate(
  fetchImpl: typeof fetch,
  url: string,
  headers: Record<string, string>,
  request: GeminiRequest,
  timeoutMs: number,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const signal = request.signal
    ? AbortSignal.any([request.signal, controller.signal])
    : controller.signal;
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({
        model: request.model,
        contents: [{ role: "user", parts: [{ text: request.prompt }] }],
        generationConfig: { responseMimeType: "application/json" },
      }),
      signal,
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
      return postGeminiGenerate(
        fetchImpl,
        `${base}/${routeSuffix}`,
        {},
        request,
        25_000,
      );
    },
  };
}

export const DIRECT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com";

/**
 * Direct Google Generative Language transport for deployments (such as Fly.io)
 * that cannot reach the Sprite connector gateway. The API key is sent only in
 * the x-goog-api-key header and is never placed in the URL or error messages.
 */
export function createDirectGeminiTransport(options: {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): GeminiTransport {
  const fetchImpl = options.fetchImpl ?? fetch;
  return {
    async generate(connector, request) {
      const routeSuffix = process.env.PROSPECT_RADAR_GEMINI_GENERATE_PATH;
      if (!connector.baseUrl || !routeSuffix || !hasSafeRelativePath(routeSuffix)) {
        throw new ProfileExtractionError(
          "MODEL_UNAVAILABLE",
          "No verified Gemini API route is configured.",
        );
      }
      const connectorBase = connector.baseUrl.replace(/\/+$/, "");
      const url = `${connectorBase}/${routeSuffix}`;
      const apiKey = options.apiKey.trim();
      if (!apiKey) {
        throw new ProfileExtractionError(
          "MODEL_UNAVAILABLE",
          "No Gemini API key is configured.",
        );
      }
      return postGeminiGenerate(
        fetchImpl,
        url,
        { "x-goog-api-key": apiKey },
        request,
        options.timeoutMs ?? 25_000,
      );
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

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let raw: unknown;
    try {
      raw = await transport.generate(connector, {
        model,
        prompt: buildProfileExtractionPrompt(description),
      });
      return parseProfileExtractionResult(raw);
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
