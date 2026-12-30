import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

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

export function isStageAuthEmailAdapterConfigured(): boolean {
  return process.env.STAGE_AUTH_EMAIL_ADAPTER === "test";
}

/**
 * The only adapter available in this slice is the local test adapter. Live
 * email delivery is an explicit external dependency for a later slice.
 */
export function getStageAuthEmailAdapter(): AuthEmailAdapter {
  const configured = process.env.STAGE_AUTH_EMAIL_ADAPTER;
  if (configured !== "test") {
    throw new Error(
      "Stage authentication email adapter is not configured; set STAGE_AUTH_EMAIL_ADAPTER=test for development",
    );
  }
  const directory =
    process.env.STAGE_AUTH_EMAIL_TEST_DIR ??
    path.join(tmpdir(), "prospect-radar-stage-email-test");
  return createTestAuthEmailAdapter(path.resolve(/*turbopackIgnore: true*/ directory));
}

export function getStageAuthPublicUrl(): string {
  const configured =
    process.env.STAGE_AUTH_PUBLIC_URL ?? process.env.NEXT_PUBLIC_APP_URL;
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
