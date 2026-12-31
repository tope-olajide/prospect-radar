import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  discoverSpriteConnector,
  spriteConnectorsEnabled,
  type ConnectorDiscoverer,
} from "@/integrations/sprite-connectors";
import { getResendSenderConfig } from "@/modules/resend/config";

export type AuthEmailPurpose = "verify_email" | "reset_password";

export type AuthEmailMessage = {
  purpose: AuthEmailPurpose;
  to: string;
  subject: string;
  text: string;
  link: string;
  createdAt: string;
};

export interface AuthEmailAdapter {
  readonly name: string;
  deliver(message: AuthEmailMessage): Promise<void>;
}

/**
 * Development-only delivery. Messages are written to a private-by-intent local
 * directory and are never logged or served by the application. An operator
 * reads the sink when exercising a staging account. No live provider is wired.
 */
export function createTestAuthEmailAdapter(directory: string): AuthEmailAdapter {
  return {
    name: "test",
    async deliver(message) {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const file = path.join(
        directory,
        `${Date.now()}-${randomUUID()}.json`,
      );
      await writeFile(file, `${JSON.stringify(message, null, 2)}\n`, {
        encoding: "utf8",
        mode: 0o600,
      });
    },
  };
}

const DEFAULT_RESEND_API_BASE_URL = "https://api.resend.com";

export function resendAuthEmailConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const sender = getResendSenderConfig();
  if (!sender.configured) return false;
  return Boolean(env.RESEND_API_KEY?.trim()) || spriteConnectorsEnabled(env);
}

/**
 * Production auth email delivery through Resend's HTTPS API. The API key and
 * sender configuration stay server-side; message links and addresses are never
 * logged. The sender domain must already be verified in Resend. On a Fly
 * Sprite with the Resend connector, the gateway injects the credential and no
 * Authorization header is sent.
 */
export function createResendAuthEmailAdapter(
  fetchImpl: typeof fetch = fetch,
  env: Record<string, string | undefined> = process.env,
  options: { discover?: ConnectorDiscoverer } = {},
): AuthEmailAdapter {
  return {
    name: "resend",
    async deliver(message) {
      const apiKey = env.RESEND_API_KEY?.trim();
      const sender = getResendSenderConfig();
      if (!sender.configured || !sender.fromAddress) {
        throw new Error("Resend auth email delivery is not configured");
      }
      let baseUrl: string;
      let authHeaders: Record<string, string>;
      if (apiKey) {
        baseUrl = (
          env.RESEND_API_BASE_URL?.trim() || DEFAULT_RESEND_API_BASE_URL
        ).replace(/\/+$/, "");
        authHeaders = { Authorization: `Bearer ${apiKey}` };
      } else if (spriteConnectorsEnabled(env)) {
        const connector = await discoverSpriteConnector("resend", "send", {
          discover: options.discover,
        });
        if (!connector?.baseUrl) {
          throw new Error("The Resend connector is not connected.");
        }
        baseUrl = connector.baseUrl.replace(/\/+$/, "");
        authHeaders = {};
      } else {
        throw new Error("Resend auth email delivery is not configured");
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);
      try {
        const response = await fetchImpl(`${baseUrl}/emails`, {
          method: "POST",
          redirect: "error",
          headers: {
            ...authHeaders,
            "Content-Type": "application/json",
            "Idempotency-Key": `auth-${message.purpose}-${randomUUID()}`,
          },
          body: JSON.stringify({
            from: sender.fromAddress,
            to: [message.to],
            subject: message.subject,
            text: message.text,
          }),
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`Resend rejected the message (HTTP ${response.status})`);
        }
        await response.body?.cancel().catch(() => undefined);
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
          throw new Error("Resend did not respond in time");
        }
        throw error;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export function isStageAuthEmailAdapterConfigured(): boolean {
  const configured = process.env.STAGE_AUTH_EMAIL_ADAPTER;
  if (configured === "test") return true;
  if (configured === "resend") return resendAuthEmailConfigured();
  return false;
}

export function getStageAuthEmailAdapter(): AuthEmailAdapter {
  const configured = process.env.STAGE_AUTH_EMAIL_ADAPTER;
  if (configured === "resend") {
    if (!resendAuthEmailConfigured()) {
      throw new Error(
        "Resend authentication email is not configured; set RESEND_API_KEY or enable the Sprite Resend connector, plus PROSPECT_RADAR_RESEND_FROM and PROSPECT_RADAR_RESEND_DOMAIN",
      );
    }
    return createResendAuthEmailAdapter();
  }
  if (configured !== "test") {
    throw new Error(
      "Stage authentication email adapter is not configured; set STAGE_AUTH_EMAIL_ADAPTER=resend for production",
    );
  }
  const directory =
    process.env.STAGE_AUTH_EMAIL_TEST_DIR ??
    path.join(tmpdir(), "prospect-radar-stage-email-test");
  return createTestAuthEmailAdapter(path.resolve(/*turbopackIgnore: true*/ directory));
}

export function getStageAuthPublicUrl(): string {
  const configured =
    process.env.STAGE_AUTH_PUBLIC_URL ??
    process.env.NEXT_PUBLIC_APP_URL ??
    process.env.PROSPECT_RADAR_APP_URL;
  if (!configured && process.env.NODE_ENV === "production") {
    throw new Error("STAGE_AUTH_PUBLIC_URL is required for stage authentication");
  }
  let url: URL;
  try {
    url = new URL(configured ?? "http://localhost:3000");
  } catch {
    throw new Error("STAGE_AUTH_PUBLIC_URL must be a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("STAGE_AUTH_PUBLIC_URL must use http or https");
  }
  return url.toString().replace(/\/$/, "");
}

export function buildStageAuthLink(
  pathname: "/stage/verify-email" | "/stage/reset-password",
  token: string,
): string {
  return `${getStageAuthPublicUrl()}${pathname}?token=${encodeURIComponent(token)}`;
}
