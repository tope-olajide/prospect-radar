import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createDirectGeminiTransport,
  DIRECT_GEMINI_BASE_URL,
  ProfileExtractionError,
} from "@/integrations/gemini";
import { getStagingGeminiRuntime } from "@/modules/gemini/runtime";

const CONNECTOR = {
  name: "gemini",
  state: "connected" as const,
  baseUrl: DIRECT_GEMINI_BASE_URL,
  allowedOperations: ["generate"],
};

const ENV_KEYS = [
  "GEMINI_STAGING_ENABLED",
  "GEMINI_STAGING_LIVE_ENABLED",
  "GEMINI_STAGING_TEST_DOUBLE",
  "PROSPECT_RADAR_GEMINI_MODEL",
  "PROSPECT_RADAR_GEMINI_GENERATE_PATH",
  "GEMINI_STAGING_ALLOWED_MODELS",
  "GEMINI_STAGING_ALLOWED_ROUTE_PATHS",
  "GEMINI_API_KEY",
  "GEMINI_API_BASE_URL",
  "STAGE_AUTH_PUBLIC_URL",
] as const;

describe("direct Gemini transport", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("posts generateContent with the key in the x-goog-api-key header only", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "{\"facts\":[]}" }] } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const transport = createDirectGeminiTransport({
      apiKey: "test-secret-key",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    vi.stubEnv(
      "PROSPECT_RADAR_GEMINI_GENERATE_PATH",
      "v1beta/models/gemini-2.5-flash:generateContent",
    );
    const result = await transport.generate(CONNECTOR, {
      model: "gemini-2.5-flash",
      prompt: "Extract profile facts",
    });
    expect(result).toMatchObject({ candidates: expect.any(Array) });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      `${DIRECT_GEMINI_BASE_URL}/v1beta/models/gemini-2.5-flash:generateContent`,
    );
    expect(url).not.toContain("test-secret-key");
    expect(init.headers).toMatchObject({
      "Content-Type": "application/json",
      "x-goog-api-key": "test-secret-key",
    });
    const body = JSON.parse(String(init.body));
    expect(body.contents[0].parts[0].text).toBe("Extract profile facts");
    expect(body.generationConfig.responseMimeType).toBe("application/json");
  });

  it("redacts provider failures and never includes the key", async () => {
    const fetchMock = vi.fn(async () => new Response("denied", { status: 403 }));
    const transport = createDirectGeminiTransport({
      apiKey: "test-secret-key",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    vi.stubEnv(
      "PROSPECT_RADAR_GEMINI_GENERATE_PATH",
      "v1beta/models/gemini-2.5-flash:generateContent",
    );
    const failure = await transport
      .generate(CONNECTOR, { model: "gemini-2.5-flash", prompt: "x" })
      .catch((error) => error);
    expect(failure).toBeInstanceOf(ProfileExtractionError);
    expect((failure as ProfileExtractionError).code).toBe("MODEL_UNAVAILABLE");
    expect((failure as Error).message).not.toContain("test-secret-key");
  });

  it("runtime selects the direct transport when GEMINI_API_KEY is configured", async () => {
    const previous = new Map(ENV_KEYS.map((key) => [key, process.env[key]]));
    try {
      vi.stubEnv("GEMINI_STAGING_ENABLED", "true");
      vi.stubEnv("GEMINI_STAGING_LIVE_ENABLED", "true");
      vi.stubEnv("GEMINI_STAGING_TEST_DOUBLE", "false");
      vi.stubEnv("PROSPECT_RADAR_GEMINI_MODEL", "gemini-2.5-flash");
      vi.stubEnv(
        "PROSPECT_RADAR_GEMINI_GENERATE_PATH",
        "v1beta/models/gemini-2.5-flash:generateContent",
      );
      vi.stubEnv("GEMINI_STAGING_ALLOWED_MODELS", "gemini-2.5-flash");
      vi.stubEnv(
        "GEMINI_STAGING_ALLOWED_ROUTE_PATHS",
        "v1beta/models/gemini-2.5-flash:generateContent",
      );
      vi.stubEnv("GEMINI_API_KEY", "test-secret-key");
      vi.stubEnv("GEMINI_API_BASE_URL", "https://generativelanguage.googleapis.com");
      const runtime = await getStagingGeminiRuntime();
      expect(runtime.mode).toBe("live");
      expect(runtime.connector.baseUrl).toBe(DIRECT_GEMINI_BASE_URL);
      expect(runtime.connector.state).toBe("connected");
      expect(runtime.transport.generate).toBeTypeOf("function");
    } finally {
      for (const key of ENV_KEYS) {
        const value = previous.get(key);
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
