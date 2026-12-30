import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import {
  setPostgresContext,
  withPostgresContext,
  withPostgresTransaction,
} from "@/db/postgres/pool";
import { logEvent } from "@/lib/structured-log";
import {
  buildStageAuthLink,
  getStageAuthEmailAdapter,
  getStageAuthPublicUrl,
  type AuthEmailAdapter,
  type AuthEmailPurpose,
} from "@/modules/auth/email-delivery";
import { hashPassword } from "@/modules/auth/password";

export const VERIFY_EMAIL_TTL_MS = 24 * 60 * 60 * 1000;
export const RESET_PASSWORD_TTL_MS = 30 * 60 * 1000;
const SIGNUP_THROTTLE_LIMIT = 8;
const EMAIL_THROTTLE_LIMIT = 3;
const THROTTLE_WINDOW_MS = 15 * 60 * 1000;

export const emailAddressSchema = z
  .string()
  .trim()
  .email()
  .max(320)
  .transform((value) => value.toLowerCase());

export const signupSchema = z.object({
  email: emailAddressSchema,
  password: z.string().min(12).max(1024),
});

export const resetPasswordSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/),
  password: z.string().min(12).max(1024),
});

export const authTokenSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/),
});

export type SignupResult =
  | { kind: "created"; userId: string; workspaceId: string; emailSent: boolean }
  | { kind: "existing" }
  | { kind: "throttled"; retryAfterSeconds: number };

export type AuthEmailRequestResult =
  | { kind: "accepted"; emailSent: boolean }
  | { kind: "throttled"; retryAfterSeconds: number };

export type TokenOutcome =
  | { kind: "verified"; userId: string }
  | { kind: "invalid" }
  | { kind: "reset" }
  | { kind: "not_reset" };

type TokenPurpose = AuthEmailPurpose;

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505"
  );
}

function throttleKey(
  scope: string,
  normalizedEmail: string,
  clientIp: string,
): string {
  return createHash("sha256")
    .update(`${scope}:${normalizedEmail}:${clientIp}`)
    .digest("hex");
}

async function consumeThrottle(
  pool: Pool,
  input: {
    scope: string;
    email: string;
    clientIp: string;
    limit: number;
    now: Date;
  },
): Promise<{ allowed: true } | { allowed: false; retryAfterSeconds: number }> {
  const resetAt = new Date(input.now.getTime() + THROTTLE_WINDOW_MS);
  const result = await pool.query<{ failures: number; resetAt: Date }>(
    `INSERT INTO auth_throttle (throttle_key, failures, reset_at, updated_at)
     VALUES ($1, 1, $2, $3)
     ON CONFLICT (throttle_key) DO UPDATE SET
       failures = CASE
         WHEN auth_throttle.reset_at <= $3 THEN 1
         ELSE auth_throttle.failures + 1
       END,
       reset_at = CASE
         WHEN auth_throttle.reset_at <= $3 THEN $2
         ELSE auth_throttle.reset_at
       END,
       updated_at = $3
     RETURNING failures, reset_at AS "resetAt"`,
    [throttleKey(input.scope, input.email, input.clientIp), resetAt, input.now],
  );
  const row = result.rows[0];
  if (!row || row.failures <= input.limit) return { allowed: true };
  return {
    allowed: false,
    retryAfterSeconds: Math.max(
      1,
      Math.ceil((row.resetAt.getTime() - input.now.getTime()) / 1000),
    ),
  };
}

async function issueToken(
  client: PoolClient,
  input: {
    userId: string;
    purpose: TokenPurpose;
    now: Date;
    ttlMs: number;
  },
): Promise<string> {
  await client.query(
    `UPDATE auth_tokens
        SET revoked_at = $2
      WHERE user_id = $1
        AND purpose = $3
        AND used_at IS NULL
        AND revoked_at IS NULL`,
    [input.userId, input.now, input.purpose],
  );
  const token = randomBytes(32).toString("hex");
  await client.query(
    `INSERT INTO auth_tokens
       (user_id, purpose, token_hash, expires_at, created_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      input.userId,
      input.purpose,
      tokenHash(token),
      new Date(input.now.getTime() + input.ttlMs),
      input.now,
    ],
  );
  return token;
}

function emailContent(purpose: TokenPurpose, link: string): {
  subject: string;
  text: string;
} {
  if (purpose === "verify_email") {
    return {
      subject: "Verify your Prospect Radar email",
      text: `Use this link to verify your email and activate your private workspace:\n\n${link}\n\nThis link can be used once and expires in 24 hours. If you did not create this account, you can ignore this message.`,
    };
  }
  return {
    subject: "Reset your Prospect Radar password",
    text: `Use this link to choose a new password:\n\n${link}\n\nThis link can be used once and expires in 30 minutes. If you did not request a reset, you can ignore this message.`,
  };
}

async function deliverAuthEmail(
  adapter: AuthEmailAdapter,
  purpose: TokenPurpose,
  email: string,
  token: string,
  now: Date,
): Promise<boolean> {
  const link = buildStageAuthLink(
    purpose === "verify_email" ? "/stage/verify-email" : "/stage/reset-password",
    token,
  );
  const content = emailContent(purpose, link);
  try {
    await adapter.deliver({
      purpose,
      to: email,
      subject: content.subject,
      text: content.text,
      link,
      createdAt: now.toISOString(),
    });
    return true;
  } catch (error) {
    logEvent("stage_auth_email_failed", {
      purpose,
      error: error instanceof Error ? error.name : "unknown",
    });
    return false;
  }
}

/**
 * Create the account, private workspace, owner membership and initial profile
 * state in one transaction. The verification token is hashed in the same
 * transaction; the message is delivered only after the commit.
 */
export async function registerWithEmail(
  pool: Pool,
  input: {
    email: string;
    password: string;
    clientIp: string;
    adapter?: AuthEmailAdapter;
    now?: Date;
  },
): Promise<SignupResult> {
  const now = input.now ?? new Date();
  const email = emailAddressSchema.parse(input.email);
  const parsed = signupSchema.parse({
    email,
    password: input.password,
  });
  const adapter = input.adapter ?? getStageAuthEmailAdapter();
  getStageAuthPublicUrl();

  const throttle = await consumeThrottle(pool, {
    scope: "signup",
    email,
    clientIp: input.clientIp,
    limit: SIGNUP_THROTTLE_LIMIT,
    now,
  });
  if (!throttle.allowed) {
    return {
      kind: "throttled",
      retryAfterSeconds: throttle.retryAfterSeconds,
    };
  }

  const passwordHash = await hashPassword(parsed.password);
  let rawToken = "";
  const userId = randomUUID();
  const workspaceId = randomUUID();

  try {
    await withPostgresTransaction(pool, { workspaceId, userId }, async (client) => {
      const user = await client.query<{ id: string }>(
        `INSERT INTO users (id, email, password_hash)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [userId, email, passwordHash],
      );
      if (user.rows[0]?.id !== userId) throw new Error("Signup identity was not created");

      const workspace = await client.query<{ id: string }>(
        `INSERT INTO workspaces (id, name)
         VALUES ($1, 'Personal workspace')
         RETURNING id`,
        [workspaceId],
      );
      if (workspace.rows[0]?.id !== workspaceId) {
        throw new Error("Signup workspace was not created");
      }

      await client.query(
        `INSERT INTO workspace_memberships (workspace_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [workspaceId, userId],
      );
      await client.query(
        `INSERT INTO profiles (id, workspace_id, updated_at)
         VALUES ($1, $2, $3)`,
        [randomUUID(), workspaceId, now],
      );
      await client.query(
        `INSERT INTO onboarding_state (workspace_id, updated_at)
         VALUES ($1, $2)`,
        [workspaceId, now],
      );
      rawToken = await issueToken(client, {
        userId,
        purpose: "verify_email",
        now,
        ttlMs: VERIFY_EMAIL_TTL_MS,
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      logEvent("stage_signup_existing_account", {});
      return { kind: "existing" };
    }
    throw error;
  }

  logEvent("stage_signup_created", { userId, workspaceId });
  const emailSent = await deliverAuthEmail(
    adapter,
    "verify_email",
    email,
    rawToken,
    now,
  );
  return { kind: "created", userId, workspaceId, emailSent };
}

/**
 * Resend is deliberately indistinguishable from an unknown or already verified
 * account at the HTTP boundary. Only an unverified account receives a message.
 */
export async function requestEmailVerification(
  pool: Pool,
  input: {
    email: string;
    clientIp: string;
    adapter?: AuthEmailAdapter;
    now?: Date;
  },
): Promise<AuthEmailRequestResult> {
  const now = input.now ?? new Date();
  const email = emailAddressSchema.parse(input.email);
  const adapter = input.adapter ?? getStageAuthEmailAdapter();
  getStageAuthPublicUrl();

  const throttle = await consumeThrottle(pool, {
    scope: "resend_verification",
    email,
    clientIp: input.clientIp,
    limit: EMAIL_THROTTLE_LIMIT,
    now,
  });
  if (!throttle.allowed) {
    return {
      kind: "throttled",
      retryAfterSeconds: throttle.retryAfterSeconds,
    };
  }

  let rawToken: string | null = null;
  await withPostgresContext(pool, { loginIdentifier: email }, async (client) => {
    const user = await client.query<{
      id: string;
      email: string | null;
      emailVerifiedAt: Date | null;
    }>(
      `SELECT id, email, email_verified_at AS "emailVerifiedAt"
         FROM users
        WHERE email IS NOT NULL AND lower(email) = lower($1)
        FOR UPDATE`,
      [email],
    );
    const account = user.rows[0];
    if (!account || !account.email || account.emailVerifiedAt !== null) return;
    await setPostgresContext(client, { userId: account.id });
    rawToken = await issueToken(client, {
      userId: account.id,
      purpose: "verify_email",
      now,
      ttlMs: VERIFY_EMAIL_TTL_MS,
    });
  });

  if (!rawToken) return { kind: "accepted", emailSent: false };
  const emailSent = await deliverAuthEmail(
    adapter,
    "verify_email",
    email,
    rawToken,
    now,
  );
  return { kind: "accepted", emailSent };
}

/**
 * A reset token is issued only for a verified email address. The request result
 * stays generic; unknown, unverified and username-only accounts receive nothing.
 */
export async function requestPasswordReset(
  pool: Pool,
  input: {
    email: string;
    clientIp: string;
    adapter?: AuthEmailAdapter;
    now?: Date;
  },
): Promise<AuthEmailRequestResult> {
  const now = input.now ?? new Date();
  const email = emailAddressSchema.parse(input.email);
  const adapter = input.adapter ?? getStageAuthEmailAdapter();
  getStageAuthPublicUrl();

  const throttle = await consumeThrottle(pool, {
    scope: "reset_password",
    email,
    clientIp: input.clientIp,
    limit: EMAIL_THROTTLE_LIMIT,
    now,
  });
  if (!throttle.allowed) {
    return {
      kind: "throttled",
      retryAfterSeconds: throttle.retryAfterSeconds,
    };
  }

  let rawToken: string | null = null;
  await withPostgresContext(pool, { loginIdentifier: email }, async (client) => {
    const user = await client.query<{
      id: string;
      email: string | null;
      emailVerifiedAt: Date | null;
    }>(
      `SELECT id, email, email_verified_at AS "emailVerifiedAt"
         FROM users
        WHERE email IS NOT NULL AND lower(email) = lower($1)
        FOR UPDATE`,
      [email],
    );
    const account = user.rows[0];
    if (!account || !account.email || account.emailVerifiedAt === null) return;
    await setPostgresContext(client, { userId: account.id });
    rawToken = await issueToken(client, {
      userId: account.id,
      purpose: "reset_password",
      now,
      ttlMs: RESET_PASSWORD_TTL_MS,
    });
  });

  if (!rawToken) return { kind: "accepted", emailSent: false };
  const emailSent = await deliverAuthEmail(
    adapter,
    "reset_password",
    email,
    rawToken,
    now,
  );
  return { kind: "accepted", emailSent };
}

/**
 * Consumes a verification token once. Expired, revoked, reused or wrong-purpose
 * tokens all produce the same failure result.
 */
export async function verifyEmailToken(
  pool: Pool,
  input: { token: string; now?: Date },
): Promise<TokenOutcome> {
  if (!authTokenSchema.safeParse({ token: input.token }).success) {
    return { kind: "invalid" };
  }
  const now = input.now ?? new Date();

  return withPostgresContext(
    pool,
    { authTokenHash: tokenHash(input.token) },
    async (client) => {
      const result = await client.query<{
        tokenId: string;
        userId: string;
        usedAt: Date | null;
        revokedAt: Date | null;
        expiresAt: Date;
        purpose: TokenPurpose;
      }>(
        `SELECT t.id AS "tokenId", t.user_id AS "userId",
                t.used_at AS "usedAt", t.revoked_at AS "revokedAt",
                t.expires_at AS "expiresAt", t.purpose
           FROM auth_tokens t
          WHERE t.token_hash = $1
          FOR UPDATE`,
        [tokenHash(input.token)],
      );
      const token = result.rows[0];
      if (
        !token ||
        token.purpose !== "verify_email" ||
        token.usedAt !== null ||
        token.revokedAt !== null ||
        token.expiresAt.getTime() <= now.getTime()
      ) {
        return { kind: "invalid" };
      }

      await setPostgresContext(client, { userId: token.userId });
      const user = await client.query<{ email: string | null }>(
        "SELECT email FROM users WHERE id = $1",
        [token.userId],
      );
      if (!user.rows[0]?.email) return { kind: "invalid" };

      await client.query(
        `UPDATE users
            SET email_verified_at = COALESCE(email_verified_at, $2)
          WHERE id = $1`,
        [token.userId, now],
      );
      await client.query(
        `UPDATE auth_tokens
            SET used_at = $2
          WHERE id = $1`,
        [token.tokenId, now],
      );
      await client.query(
        `UPDATE auth_tokens
            SET revoked_at = $2
          WHERE user_id = $1
            AND purpose = 'verify_email'
            AND id <> $3
            AND used_at IS NULL
            AND revoked_at IS NULL`,
        [token.userId, now, token.tokenId],
      );
      return { kind: "verified", userId: token.userId };
    },
  );
}

/**
 * Consumes a reset token once, changes the password and revokes every existing
 * session for that user in the same transaction.
 */
export async function resetPasswordWithToken(
  pool: Pool,
  input: { token: string; password: string; now?: Date },
): Promise<TokenOutcome> {
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) return { kind: "not_reset" };
  const now = input.now ?? new Date();
  const passwordHash = await hashPassword(parsed.data.password);

  return withPostgresContext(
    pool,
    { authTokenHash: tokenHash(parsed.data.token) },
    async (client) => {
      const result = await client.query<{
        tokenId: string;
        userId: string;
        usedAt: Date | null;
        revokedAt: Date | null;
        expiresAt: Date;
        purpose: TokenPurpose;
      }>(
        `SELECT t.id AS "tokenId", t.user_id AS "userId",
                t.used_at AS "usedAt", t.revoked_at AS "revokedAt",
                t.expires_at AS "expiresAt", t.purpose
           FROM auth_tokens t
          WHERE t.token_hash = $1
          FOR UPDATE`,
        [tokenHash(parsed.data.token)],
      );
      const token = result.rows[0];
      if (!token || token.purpose !== "reset_password") {
        return { kind: "not_reset" };
      }

      await setPostgresContext(client, { userId: token.userId });
      const user = await client.query<{ emailVerifiedAt: Date | null }>(
        `SELECT email_verified_at AS "emailVerifiedAt"
           FROM users WHERE id = $1`,
        [token.userId],
      );
      if (
        token.usedAt !== null ||
        token.revokedAt !== null ||
        user.rows[0]?.emailVerifiedAt === null ||
        token.expiresAt.getTime() <= now.getTime()
      ) {
        return { kind: "not_reset" };
      }

      await client.query(
        `UPDATE users SET password_hash = $2 WHERE id = $1`,
        [token.userId, passwordHash],
      );
      await client.query(
        `UPDATE sessions
            SET revoked_at = $2
          WHERE user_id = $1 AND revoked_at IS NULL`,
        [token.userId, now],
      );
      await client.query(
        `UPDATE auth_tokens
            SET used_at = $2
          WHERE id = $1`,
        [token.tokenId, now],
      );
      await client.query(
        `UPDATE auth_tokens
            SET revoked_at = $2
          WHERE user_id = $1
            AND purpose = 'reset_password'
            AND id <> $3
            AND used_at IS NULL
            AND revoked_at IS NULL`,
        [token.userId, now, token.tokenId],
      );
      return { kind: "reset" };
    },
  );
}
