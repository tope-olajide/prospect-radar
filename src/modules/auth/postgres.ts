import crypto from "node:crypto";
import type { Pool } from "pg";
import { z } from "zod";
import {
  setPostgresContext,
  withPostgresContext,
  withPostgresTransaction,
} from "@/db/postgres/pool";
import { logEvent } from "@/lib/structured-log";
import { hashPassword, verifyPassword } from "./password";

export const STAGE_SESSION_COOKIE = "pr_pg_session";
export const STAGE_CSRF_COOKIE = "pr_pg_csrf";
export const STAGE_SESSION_TTL_SECONDS = 8 * 60 * 60;

const THROTTLE_WINDOW_MS = 15 * 60 * 1000;
const THROTTLE_LIMIT = 5;

// A valid but intentionally unusable scrypt record, used to keep unknown-user
// attempts close to the same cost as known-user attempts.
const DUMMY_PASSWORD_HASH =
  "e73287a7486874a0c34bbb8f073a09ee:3032b131a315f6aa2305ab7fe8ef0e30a045c88c29ebbcb8de86eb809c4998c036620945daf73cbd2b412ed6e04305474bc8363880a86427c6e57293f1e29360";

export type StagingSession = {
  sessionId: string;
  userId: string;
  workspaceId: string;
  role: string;
};

export type StagingWorkspace = {
  id: string;
  name: string;
  userId: string;
  email: string | null;
  username: string | null;
};

export type LoginResult =
  | {
      kind: "ok";
      token: string;
      expiresAt: string;
      userId: string;
      workspaceId: string;
    }
  | { kind: "invalid" }
  | { kind: "throttled"; retryAfterSeconds: number };

export const workspaceNameSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .refine((value) => value.length > 0, "Workspace name is required"),
});

export const loginSchema = z.object({
  identifier: z.string().trim().min(1).max(320),
  password: z.string().min(1).max(1024),
  csrfToken: z.string().min(32).max(128),
});

function normalizeIdentifier(identifier: string): string {
  return identifier.trim().toLowerCase();
}

/** A digest avoids retaining raw usernames and addresses in auth_throttle. */
export function loginThrottleKey(identifier: string, clientIp: string): string {
  return crypto
    .createHash("sha256")
    .update(`stage-login:${normalizeIdentifier(identifier)}:${clientIp}`, "utf8")
    .digest("hex");
}

function sessionTokenHash(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

function tokenLooksValid(token: string): boolean {
  return /^[a-f0-9]{64}$/.test(token);
}

async function readThrottle(
  pool: Pool,
  throttleKey: string,
  now: Date,
): Promise<{ retryAfterSeconds: number } | null> {
  const result = await pool.query<{ failures: number; reset_at: Date }>(
    "SELECT failures, reset_at FROM auth_throttle WHERE throttle_key = $1",
    [throttleKey],
  );
  const row = result.rows[0];
  if (!row || row.failures < THROTTLE_LIMIT || row.reset_at <= now) return null;
  return {
    retryAfterSeconds: Math.max(1, Math.ceil((row.reset_at.getTime() - now.getTime()) / 1000)),
  };
}

async function recordFailure(pool: Pool, throttleKey: string, now: Date): Promise<void> {
  const resetAt = new Date(now.getTime() + THROTTLE_WINDOW_MS);
  await pool.query(
    `INSERT INTO auth_throttle (throttle_key, failures, reset_at, updated_at)
     VALUES ($1, 1, $2, $3)
     ON CONFLICT (throttle_key) DO UPDATE SET
       failures = CASE
         WHEN auth_throttle.reset_at <= EXCLUDED.updated_at THEN 1
         ELSE auth_throttle.failures + 1
       END,
       reset_at = CASE
         WHEN auth_throttle.reset_at <= EXCLUDED.updated_at THEN EXCLUDED.reset_at
         ELSE auth_throttle.reset_at
       END,
       updated_at = EXCLUDED.updated_at`,
    [throttleKey, resetAt, now],
  );
}

/**
 * Authenticate a verified staging account. A session records exactly one user
 * and one workspace; ambiguous or multiple-owner accounts are rejected rather
 * than guessing which tenant to show.
 */
export async function loginWithPassword(
  pool: Pool,
  input: {
    identifier: string;
    password: string;
    clientIp: string;
    now?: Date;
    ttlSeconds?: number;
  },
): Promise<LoginResult> {
  const now = input.now ?? new Date();
  const throttleKey = loginThrottleKey(input.identifier, input.clientIp);
  const throttled = await readThrottle(pool, throttleKey, now);
  if (throttled) {
    logEvent("stage_login_throttled", {});
    return { kind: "throttled", ...throttled };
  }

  const identifier = normalizeIdentifier(input.identifier);
  const candidates = await withPostgresContext(
    pool,
    { loginIdentifier: identifier },
    (client) =>
      client.query<{
        userId: string;
        passwordHash: string;
        email: string | null;
        username: string | null;
        emailVerifiedAt: Date | null;
      }>(
        `SELECT u.id AS "userId", u.password_hash AS "passwordHash",
                u.email, u.username, u.email_verified_at AS "emailVerifiedAt"
           FROM users u
          WHERE (u.email IS NOT NULL AND lower(u.email) = lower($1))
             OR (u.username IS NOT NULL AND lower(u.username) = lower($1))
          LIMIT 2`,
        [identifier],
      ),
  );

  const candidate = candidates.rows.length === 1 ? candidates.rows[0] : null;
  const passwordOk = await verifyPassword(
    input.password,
    candidate?.passwordHash ?? DUMMY_PASSWORD_HASH,
  );
  const usernameOnly =
    candidate !== null && candidate.email === null && candidate.username !== null;
  const verified = candidate !== null && (candidate.emailVerifiedAt !== null || usernameOnly);

  if (!candidate || !passwordOk || !verified) {
    await recordFailure(pool, throttleKey, now);
    logEvent("stage_login_failure", {
      reason: !candidate ? "no_single_account" : !passwordOk ? "bad_password" : "unverified",
    });
    return { kind: "invalid" };
  }

  const owners = await withPostgresContext(pool, { userId: candidate.userId }, (client) =>
    client.query<{ workspaceId: string; role: string }>(
      `SELECT wm.workspace_id AS "workspaceId", wm.role
         FROM workspace_memberships wm
        WHERE wm.user_id = $1 AND wm.role = 'owner'
        ORDER BY wm.created_at
        LIMIT 2`,
      [candidate.userId],
    ),
  );
  if (owners.rows.length !== 1) {
    await recordFailure(pool, throttleKey, now);
    logEvent("stage_login_failure", { reason: "no_single_owner_workspace" });
    return { kind: "invalid" };
  }

  const workspaceId = owners.rows[0].workspaceId;
  const ttlSeconds = input.ttlSeconds ?? STAGE_SESSION_TTL_SECONDS;
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();

  await withPostgresTransaction(
    pool,
    { workspaceId, userId: candidate.userId },
    async (client) => {
      await client.query("DELETE FROM auth_throttle WHERE throttle_key = $1", [throttleKey]);
      await client.query(
        `INSERT INTO sessions (user_id, workspace_id, token_hash, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [candidate.userId, workspaceId, sessionTokenHash(token), expiresAt],
      );
    },
  );

  logEvent("stage_login_success", {
    userId: candidate.userId,
    workspaceId,
  });
  return {
    kind: "ok",
    token,
    expiresAt,
    userId: candidate.userId,
    workspaceId,
  };
}

export async function resolveStagingSession(
  pool: Pool,
  token: string,
  now = new Date(),
): Promise<StagingSession | null> {
  if (!tokenLooksValid(token)) return null;
  const tokenHash = sessionTokenHash(token);
  return withPostgresContext(pool, { sessionTokenHash: tokenHash }, async (client) => {
    const result = await client.query<{
      sessionId: string;
      userId: string;
      workspaceId: string;
    }>(
      `SELECT s.id AS "sessionId", s.user_id AS "userId",
              s.workspace_id AS "workspaceId"
         FROM sessions s
        WHERE s.token_hash = $1
          AND s.revoked_at IS NULL
          AND s.expires_at > $2`,
      [tokenHash, now],
    );
    const session = result.rows[0];
    if (!session) return null;

    // Only after the secret token identifies the session do we bind the
    // user/workspace context and verify that the membership still exists.
    await setPostgresContext(client, {
      workspaceId: session.workspaceId,
      userId: session.userId,
    });
    const membership = await client.query<{ role: string }>(
      `SELECT role FROM workspace_memberships
        WHERE workspace_id = $1 AND user_id = $2`,
      [session.workspaceId, session.userId],
    );
    if (!membership.rows[0]) return null;
    return { ...session, role: membership.rows[0].role };
  });
}

export async function revokeStagingSession(
  pool: Pool,
  token: string,
  now = new Date(),
): Promise<boolean> {
  if (!tokenLooksValid(token)) return false;
  const session = await resolveStagingSession(pool, token, now);
  if (!session) return false;
  return withPostgresTransaction(pool, session, async (client) => {
    const result = await client.query(
      `UPDATE sessions SET revoked_at = $2
        WHERE id = $1 AND workspace_id = $3 AND user_id = $4
          AND revoked_at IS NULL`,
      [session.sessionId, now, session.workspaceId, session.userId],
    );
    return (result.rowCount ?? 0) > 0;
  });
}

export async function readStagingWorkspace(
  pool: Pool,
  session: StagingSession,
): Promise<StagingWorkspace | null> {
  return withPostgresTransaction(pool, session, async (client) => {
    const result = await client.query<{
      id: string;
      name: string;
      userId: string;
      email: string | null;
      username: string | null;
    }>(
      `SELECT w.id, w.name, u.id AS "userId", u.email, u.username
         FROM workspaces w
         JOIN workspace_memberships wm
           ON wm.workspace_id = w.id
          AND wm.user_id = $2
          AND wm.role = 'owner'
         JOIN users u ON u.id = wm.user_id
        WHERE w.id = $1`,
      [session.workspaceId, session.userId],
    );
    return result.rows[0] ?? null;
  });
}

export async function renameStagingWorkspace(
  pool: Pool,
  session: StagingSession,
  name: string,
): Promise<{ id: string; name: string } | null> {
  const parsed = workspaceNameSchema.safeParse({ name });
  if (!parsed.success) return null;
  const result = await withPostgresTransaction(pool, session, async (client) => {
    const updated = await client.query<{ id: string; name: string }>(
      `UPDATE workspaces w
          SET name = $2, updated_at = now()
        WHERE w.id = $1
          AND EXISTS (
            SELECT 1 FROM workspace_memberships wm
             WHERE wm.workspace_id = w.id
               AND wm.user_id = $3
               AND wm.role = 'owner'
          )
        RETURNING w.id, w.name`,
      [session.workspaceId, parsed.data.name, session.userId],
    );
    return updated.rows[0] ?? null;
  });
  if (result) {
    logEvent("stage_workspace_renamed", {
      userId: session.userId,
      workspaceId: session.workspaceId,
    });
  }
  return result;
}

const bootstrapEmailSchema = z.string().trim().email().max(320);
const bootstrapUsernameSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9._-]{3,80}$/, "Username must contain 3 to 80 safe characters");

/**
 * Server-only, one-time staging bootstrap. It never replaces an existing
 * password, never runs from application startup, and marks the operator-
 * supplied email verified. There is no public registration path.
 */
export async function bootstrapStagingOwner(
  pool: Pool,
  input: {
    email: string;
    username?: string;
    password: string;
    workspaceName: string;
  },
): Promise<{ userId: string; workspaceId: string }> {
  const email = bootstrapEmailSchema.parse(input.email).toLowerCase();
  const username = input.username ? bootstrapUsernameSchema.parse(input.username) : null;
  const password = input.password;
  if (password.length < 12) {
    throw new Error("Staging bootstrap password must be at least 12 characters");
  }
  if (password === "secret" || password.toLowerCase() === "password") {
    throw new Error("Development default passwords are not allowed");
  }
  const workspace = workspaceNameSchema.parse({ name: input.workspaceName });
  const passwordHash = await hashPassword(password);

  try {
    return await withPostgresTransaction(pool, null, async (client) => {
      const user = await client.query<{ id: string }>(
        `INSERT INTO users (email, username, password_hash, email_verified_at)
         VALUES ($1, $2, $3, now())
         RETURNING id`,
        [email, username, passwordHash],
      );
      const workspaceRow = await client.query<{ id: string }>(
        "INSERT INTO workspaces (name) VALUES ($1) RETURNING id",
        [workspace.name],
      );
      await client.query(
        `INSERT INTO workspace_memberships (workspace_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [workspaceRow.rows[0].id, user.rows[0].id],
      );
      await client.query(
        `INSERT INTO profiles (id, workspace_id, updated_at)
         VALUES ($1, $2, now())`,
        [crypto.randomUUID(), workspaceRow.rows[0].id],
      );
      await client.query(
        `INSERT INTO onboarding_state (workspace_id, updated_at)
         VALUES ($1, now())`,
        [workspaceRow.rows[0].id],
      );
      return { userId: user.rows[0].id, workspaceId: workspaceRow.rows[0].id };
    });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "23505"
    ) {
      throw new Error("A staging account with that login identifier already exists");
    }
    throw error;
  }
}
