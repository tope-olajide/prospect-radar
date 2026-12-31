import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createResendAuthEmailAdapter,
  getStageAuthEmailAdapter,
  getStageAuthPublicUrl,
  isStageAuthEmailAdapterConfigured,
  resendAuthEmailConfigured,
  type AuthEmailMessage,
} from "@/modules/auth/email-delivery";

const ENV_KEYS = [
  "STAGE_AUTH_EMAIL_ADAPTER",
  "STAGE_AUTH_PUBLIC_URL",
  "NEXT_PUBLIC_APP_URL",
  "PROSPECT_RADAR_APP_URL",
  "RESEND_API_KEY",
  "RESEND_API_BASE_URL",
  "PROSPECT_RADAR_RESEND_FROM",
  "PROSPECT_RADAR_RESEND_DOMAIN",
  "PROSPECT_RADAR_SPRITE_CONNECTORS_ENABLED",
] as const;

const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  process.env.STAGE_AUTH_EMAIL_ADAPTER = "resend";
  process.env.PROSPECT_RADAR_RESEND_FROM = "no-reply@theatomicshift.com";
  process.env.PROSPECT_RADAR_RESEND_DOMAIN = "theatomicshift.com";
  process.env.RESEND_API_KEY = "re_test_dummy_not_a_real_key";
  delete process.env.RESEND_API_BASE_URL;
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

const message: AuthEmailMessage = {
  purpose: "verify_email",
  to: "owner@example.test",
  subject: "Verify your Prospect Radar email",
  text: "Use this link: https://prospect-radar-prod.fly.dev/stage/verify-email?token=abc",
  link: "https://prospect-radar-prod.fly.dev/stage/verify-email?token=abc",
  createdAt: "2026-12-31T12:00:00.000Z",
};

describe("Resend auth email adapter", () => {
  it("is configured only when adapter, API key, sender and domain agree", () => {
    expect(isStageAuthEmailAdapterConfigured()).toBe(true);
    expect(resendAuthEmailConfigured()).toBe(true);
    expect(getStageAuthEmailAdapter().name).toBe("resend");

    delete process.env.RESEND_API_KEY;
    expect(isStageAuthEmailAdapterConfigured()).toBe(false);

    process.env.RESEND_API_KEY = "re_test_dummy_not_a_real_key";
    process.env.PROSPECT_RADAR_RESEND_FROM = "no-reply@example.test";
    expect(isStageAuthEmailAdapterConfigured()).toBe(false);
  });

  it("posts the message to Resend with bearer auth and no metadata leak", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      return new Response(JSON.stringify({ id: "msg_123" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;
    const adapter = createResendAuthEmailAdapter(fakeFetch);
    await adapter.deliver(message);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.resend.com/emails");
    expect(calls[0].init.method).toBe("POST");
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer re_test_dummy_not_a_real_key");
    expect(headers["Idempotency-Key"]).toMatch(/^auth-verify_email-/);
    const body = JSON.parse(String(calls[0].init.body)) as Record<string, unknown>;
    expect(body).toEqual({
      from: "no-reply@theatomicshift.com",
      to: ["owner@example.test"],
      subject: message.subject,
      text: message.text,
    });
    expect(JSON.stringify(body)).not.toContain("re_test_dummy_not_a_real_key");
  });

  it("throws without exposing provider response bodies on failure", async () => {
    const fakeFetch = (async () =>
      new Response(JSON.stringify({ message: "provider detail" }), {
        status: 422,
      })) as typeof fetch;
    const adapter = createResendAuthEmailAdapter(fakeFetch);
    await expect(adapter.deliver(message)).rejects.toThrow(/HTTP 422/);
    await expect(adapter.deliver(message)).rejects.not.toThrow(/provider detail/);
  });

  it("uses the Sprite Resend connector gateway without an authorization header", async () => {
    delete process.env.RESEND_API_KEY;
    process.env.PROSPECT_RADAR_SPRITE_CONNECTORS_ENABLED = "true";
    expect(isStageAuthEmailAdapterConfigured()).toBe(true);

    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        headers: (init?.headers ?? {}) as Record<string, string>,
      });
      return new Response(JSON.stringify({ id: "msg_connector" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;
    const discover = async () => ({
      name: "resend",
      state: "connected" as const,
      baseUrl: "http://sprite.internal/v1/gateway/resend/test-connector",
      allowedOperations: ["send", "webhook"],
    });
    const adapter = createResendAuthEmailAdapter(fakeFetch, process.env, {
      discover,
    });
    await adapter.deliver(message);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(
      "http://sprite.internal/v1/gateway/resend/test-connector/emails",
    );
    expect(calls[0].headers.Authorization).toBeUndefined();
    expect(calls[0].headers["Idempotency-Key"]).toMatch(/^auth-verify_email-/);
  });

  it("uses the production app URL for signup links", () => {
    delete process.env.STAGE_AUTH_PUBLIC_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
    process.env.PROSPECT_RADAR_APP_URL = "https://prospect-radar-prod.fly.dev";
    expect(getStageAuthPublicUrl()).toBe("https://prospect-radar-prod.fly.dev");
  });
});
