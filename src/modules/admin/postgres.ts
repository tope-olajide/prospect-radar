import crypto from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import {
  isPostgresStagingAdminEnabled,
  isPostgresStagingDiscoveryEnabled,
  isPostgresStagingEnabled,
  isPostgresStagingScheduledDiscoveryEnabled,
  isPostgresStagingSignupEnabled,
  isPostgresStagingWorkerEnabled,
} from "@/db/postgres/config";
import {
  setPostgresContext,
  withPostgresContext,
} from "@/db/postgres/pool";
import { logEvent } from "@/lib/structured-log";
import { hashPassword, verifyPassword } from "@/modules/auth/password";
import {
  decryptSensitive,
  encryptSensitive,
} from "@/modules/notifications/address";
import {
  DEFAULT_RECOVERY_CODE_COUNT,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  normalizeRecoveryCode,
  otpauthUri,
  verifyTotp,
} from "@/modules/admin/totp";

export const ADMIN_SESSION_COOKIE = "pr_admin_session";
export const ADMIN_CSRF_COOKIE = "pr_admin_csrf";
export const ADMIN_SESSION_TTL_SECONDS = 4 * 60 * 60;

const THROTTLE_WINDOW_MS = 15 * 60 * 1000;
const THROTTLE_LIMIT = 5;
const DUMMY_PASSWORD_HASH =
  "e73287a7486874a0c34bbb8f073a09ee:3032b131a315f6aa2305ab7fe8ef0e30a045c88c29ebbcb8de86eb809c4998c036620945daf73cbd2b412ed6e04305474bc8363880a86427c6e57293f1e29360";

export type PlatformAdminRole = "platform_owner" | "platform_operator";

export type PlatformAdminSession = {
  sessionId: string;
  adminUserId: string;
  email: string;
  role: PlatformAdminRole;
  expiresAt: string;
};

export type PlatformAdminLoginResult =
  | {
      kind: "ok";
      token: string;
      expiresAt: string;
      adminUserId: string;
      role: PlatformAdminRole;
    }
  | { kind: "invalid" }
  | { kind: "throttled"; retryAfterSeconds: number };

export type AdminActionResult<T = unknown> =
  | ({ kind: "ok" } & T)
  | { kind: "not_found" }
  | { kind: "invalid_state"; message: string }
  | { kind: "reauth_failed" };

export type AdminWorkspaceSummary = {
  workspaceId: string;
  workspaceName: string;
  workspaceCreatedAt: string;
  workspaceUpdatedAt: string;
  status: "active" | "suspended";
  statusReason: string | null;
  statusChangedAt: string | null;
  memberCount: number;
  profileCount: number;
  evidenceFileCount: number;
  evidenceItemCount: number;
  opportunityCount: number;
  jobCount: number;
  queuedJobCount: number;
  notificationCount: number;
  usageUnits: number;
  quotaPeriod: "daily" | "monthly" | "total" | null;
  quotaLimitUnits: number | null;
  quotaEnabled: boolean | null;
  quotaReason: string | null;
  quotaChangedAt: string | null;
};

export type AdminOverview = {
  service: {
    database: "ok";
    adminBoundary: "enabled" | "disabled";
    signup: "enabled" | "disabled";
    worker: "enabled" | "disabled";
    discovery: "enabled" | "disabled";
    scheduledDiscovery: "enabled" | "disabled";
    generatedAt: string;
  };
  totals: {
    workspaceCount: number;
    activeWorkspaceCount: number;
    suspendedWorkspaceCount: number;
    memberCount: number;
    profileCount: number;
    evidenceFileCount: number;
    evidenceItemCount: number;
    opportunityCount: number;
    jobCount: number;
    queuedJobCount: number;
    notificationCount: number;
    usageUnits: number;
  };
  workspaces: AdminWorkspaceSummary[];
};

export type AdminAuditEntry = {
  id: string;
  actorAdminUserId: string;
  actorEmail: string | null;
  action: string;
  targetType: "platform_admin" | "workspace";
  targetId: string;
  reason: string;
  requestId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
};

export const adminLoginSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(1).max(1024),
  mfaCode: z.string().trim().min(6).max(64),
  csrfToken: z.string().min(32).max(128),
});

const confirmSchema = z.string().trim().min(1).max(80);
const reasonSchema = z.string().trim().min(3).max(500);
const requestIdSchema = z.string().trim().min(8).max(128);

export const adminWorkspaceActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("suspend"),
      workspaceId: z.string().uuid(),
      reason: reasonSchema,
      confirmation: confirmSchema,
      currentPassword: z.string().min(1).max(1024),
      requestId: requestIdSchema.optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("reactivate"),
      workspaceId: z.string().uuid(),
      reason: reasonSchema,
      confirmation: confirmSchema,
      currentPassword: z.string().min(1).max(1024),
      requestId: requestIdSchema.optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("adjust_quota"),
      workspaceId: z.string().uuid(),
      period: z.enum(["daily", "monthly", "total"]),
      limitUnits: z.number().int().min(0).max(1_000_000),
      enabled: z.boolean(),
      reason: reasonSchema,
      confirmation: confirmSchema,
      currentPassword: z.string().min(1).max(1024),
      requestId: requestIdSchema.optional(),
    })
    .strict(),
]);

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function adminThrottleKey(email: string, clientIp: string): string {
  return crypto
    .createHash("sha256")
    .update(`admin-login:${normalizeEmail(email)}:${clientIp}`, "utf8")
    .digest("hex");
}

function tokenHash(token: string): string {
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
    retryAfterSeconds: Math.max(
      1,
      Math.ceil((row.reset_at.getTime() - now.getTime()) / 1000),
    ),
  };
}

async function recordFailure(
  pool: Pool,
  throttleKey: string,
  now: Date,
): Promise<void> {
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

async function withAdminContext<T>(
  pool: Pool,
  session: Pick<PlatformAdminSession, "adminUserId" | "sessionId">,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  return withPostgresContext(
    pool,
    {
      adminUserId: session.adminUserId,
      adminSessionId: session.sessionId,
    },
    work,
  );
}

function auditMetadata(value: Record<string, unknown>): string {
  return JSON.stringify(value);
}

/**
 * Authenticate one active platform admin. Customer credentials and customer
 * session cookies are never read by this path.
 */
export async function loginPlatformAdmin(
  pool: Pool,
  input: {
    email: string;
    password: string;
    mfaCode: string;
    clientIp: string;
    now?: Date;
    ttlSeconds?: number;
    requestId?: string;
  },
): Promise<PlatformAdminLoginResult> {
  const now = input.now ?? new Date();
  const email = normalizeEmail(input.email);
  const throttleKey = adminThrottleKey(email, input.clientIp);
  const throttled = await readThrottle(pool, throttleKey, now);
  if (throttled) {
    logEvent("platform_admin_login_throttled", {});
    return { kind: "throttled", ...throttled };
  }

  const candidates = await withPostgresContext(
    pool,
    { adminLoginIdentifier: email },
    (client) =>
      client.query<{
        id: string;
        email: string;
        passwordHash: string;
        role: PlatformAdminRole;
        status: string;
      }>(
        `SELECT id, email, password_hash AS "passwordHash",
                role, status
           FROM platform_admin_users
          WHERE lower(email) = lower($1) AND status = 'active'
          LIMIT 2`,
        [email],
      ),
  );
  const candidate = candidates.rows.length === 1 ? candidates.rows[0] : null;
  const passwordOk = await verifyPassword(
    input.password,
    candidate?.passwordHash ?? DUMMY_PASSWORD_HASH,
  );
  if (!candidate || !passwordOk) {
    await recordFailure(pool, throttleKey, now);
    logEvent("platform_admin_login_failure", {
      reason: !candidate ? "no_single_account" : "bad_password",
    });
    return { kind: "invalid" };
  }

  const token = crypto.randomBytes(32).toString("hex");
  const sessionId = crypto.randomUUID();
  const ttlSeconds = input.ttlSeconds ?? ADMIN_SESSION_TTL_SECONDS;
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();
  const requestId = requestIdSchema.safeParse(input.requestId ?? "").success
    ? input.requestId!
    : crypto.randomUUID();

  const verification = await withPostgresContext(
    pool,
    {
      adminUserId: candidate.id,
      adminSessionId: sessionId,
      adminSessionTokenHash: tokenHash(token),
      adminLoginIdentifier: candidate.email,
    },
    async (client): Promise<
      | { ok: true; method: "totp" | "recovery" }
      | { ok: false; reason: string }
    > => {
      const mfaResult = await client.query<{
        encryptedSecret: string;
        confirmedAt: Date | null;
        lastUsedStep: string | null;
      }>(
        `SELECT encrypted_secret AS "encryptedSecret",
                confirmed_at AS "confirmedAt",
                last_used_step::text AS "lastUsedStep"
           FROM platform_admin_mfa
          WHERE admin_user_id = $1
          FOR UPDATE`,
        [candidate.id],
      );
      const row = mfaResult.rows[0];
      if (!row || !row.confirmedAt) {
        return { ok: false, reason: "mfa_not_enrolled" };
      }
      let secret: string;
      try {
        secret = decryptSensitive(row.encryptedSecret);
      } catch {
        return { ok: false, reason: "mfa_unreadable" };
      }

      const submitted = input.mfaCode.trim();
      let method: "totp" | "recovery";
      if (/^\d{6}$/.test(submitted)) {
        const verified = verifyTotp(secret, submitted, { now });
        if (!verified) return { ok: false, reason: "bad_totp" };
        const lastUsed =
          row.lastUsedStep === null ? null : Number(row.lastUsedStep);
        if (lastUsed !== null && verified.matchedStep <= lastUsed) {
          return { ok: false, reason: "totp_replay" };
        }
        const updated = await client.query(
          `UPDATE platform_admin_mfa
              SET last_used_step = $2, updated_at = $3
            WHERE admin_user_id = $1
              AND (last_used_step IS NULL OR last_used_step < $2)`,
          [candidate.id, verified.matchedStep, now],
        );
        if ((updated.rowCount ?? 0) !== 1) {
          return { ok: false, reason: "totp_replay" };
        }
        method = "totp";
      } else {
        const normalized = normalizeRecoveryCode(submitted);
        if (!normalized) return { ok: false, reason: "bad_mfa_format" };
        const used = await client.query(
          `UPDATE platform_admin_recovery_codes
              SET used_at = $3
            WHERE admin_user_id = $1 AND code_hash = $2 AND used_at IS NULL
            RETURNING id`,
          [candidate.id, hashRecoveryCode(normalized), now],
        );
        if ((used.rowCount ?? 0) !== 1) {
          return { ok: false, reason: "bad_recovery_code" };
        }
        method = "recovery";
      }

      await client.query("DELETE FROM auth_throttle WHERE throttle_key = $1", [
        throttleKey,
      ]);
      await client.query(
        `INSERT INTO platform_admin_sessions
           (id, admin_user_id, token_hash, created_at, expires_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [sessionId, candidate.id, tokenHash(token), now, expiresAt],
      );
      await client.query(
        `INSERT INTO platform_admin_audit
           (actor_admin_user_id, action, target_type, target_id, reason,
            request_id, metadata_json, created_at)
         VALUES ($1, 'admin.signed_in', 'platform_admin', $1,
                 'Password and MFA authentication', $2, $3::jsonb, $4)`,
        [
          candidate.id,
          requestId,
          auditMetadata({ role: candidate.role, mfa: method }),
          now,
        ],
      );
      return { ok: true, method };
    },
  );

  if (!verification.ok) {
    await recordFailure(pool, throttleKey, now);
    logEvent("platform_admin_login_failure", { reason: verification.reason });
    return { kind: "invalid" };
  }

  logEvent("platform_admin_login_success", {
    adminUserId: candidate.id,
    role: candidate.role,
    mfa: verification.method,
  });
  return {
    kind: "ok",
    token,
    expiresAt,
    adminUserId: candidate.id,
    role: candidate.role,
  };
}

export async function resolvePlatformAdminSession(
  pool: Pool,
  token: string,
  now = new Date(),
): Promise<PlatformAdminSession | null> {
  if (!tokenLooksValid(token)) return null;
  const hash = tokenHash(token);
  return withPostgresContext(
    pool,
    { adminSessionTokenHash: hash },
    async (client) => {
      const result = await client.query<{
        sessionId: string;
        adminUserId: string;
        expiresAt: Date;
      }>(
        `SELECT id AS "sessionId", admin_user_id AS "adminUserId",
                expires_at AS "expiresAt"
           FROM platform_admin_sessions
          WHERE token_hash = $1
            AND revoked_at IS NULL
            AND expires_at > $2`,
        [hash, now],
      );
      const session = result.rows[0];
      if (!session) return null;
      await setPostgresContext(client, {
        adminUserId: session.adminUserId,
        adminSessionId: session.sessionId,
      });
      const admin = await client.query<{
        email: string;
        role: PlatformAdminRole;
        status: string;
      }>(
        `SELECT email, role, status
           FROM platform_admin_users
          WHERE id = $1`,
        [session.adminUserId],
      );
      const row = admin.rows[0];
      if (!row || row.status !== "active") return null;
      return {
        sessionId: session.sessionId,
        adminUserId: session.adminUserId,
        email: row.email,
        role: row.role,
        expiresAt: session.expiresAt.toISOString(),
      };
    },
  );
}

export async function revokePlatformAdminSession(
  pool: Pool,
  token: string,
  now = new Date(),
): Promise<boolean> {
  if (!tokenLooksValid(token)) return false;
  const session = await resolvePlatformAdminSession(pool, token, now);
  if (!session) return false;
  return withAdminContext(pool, session, async (client) => {
    const updated = await client.query(
      `UPDATE platform_admin_sessions
          SET revoked_at = $2
        WHERE id = $1 AND admin_user_id = $3 AND revoked_at IS NULL`,
      [session.sessionId, now, session.adminUserId],
    );
    if ((updated.rowCount ?? 0) === 0) return false;
    await client.query(
      `INSERT INTO platform_admin_audit
         (actor_admin_user_id, action, target_type, target_id, reason,
          request_id, metadata_json, created_at)
       VALUES ($1, 'admin.signed_out', 'platform_admin', $1,
               'Admin session revoked', $2, '{}'::jsonb, $3)`,
      [session.adminUserId, crypto.randomUUID(), now],
    );
    return true;
  });
}

/**
 * Server-only bootstrap using an owner/operator database connection. It creates
 * the immutable bootstrap record and first platform_owner identity together;
 * the runtime role has no grant to call this path.
 */
export async function bootstrapPlatformAdmin(
  pool: Pool,
  input: {
    email: string;
    password: string;
    bootstrappedBy: string;
    reason?: string;
    requestId?: string;
  },
): Promise<{ adminUserId: string }> {
  const email = normalizeEmail(z.string().email().max(320).parse(input.email));
  const bootstrappedBy = z.string().trim().min(2).max(200).parse(input.bootstrappedBy);
  const reason = reasonSchema.parse(input.reason ?? "Operator bootstrap");
  const requestId = requestIdSchema.safeParse(input.requestId ?? "").success
    ? input.requestId!
    : crypto.randomUUID();
  if (input.password.length < 12) {
    throw new Error("Platform admin bootstrap password must be at least 12 characters");
  }
  if (input.password === "secret" || input.password.toLowerCase() === "password") {
    throw new Error("Development default passwords are not allowed");
  }
  const passwordHash = await hashPassword(input.password);
  const adminUserId = crypto.randomUUID();

  try {
    return await withPostgresContext(pool, { adminUserId }, async (client) => {
      const existing = await client.query("SELECT 1 FROM platform_admin_bootstrap LIMIT 1");
      if (existing.rows[0]) {
        throw new Error("Platform admin bootstrap already completed");
      }
      await client.query(
        `INSERT INTO platform_admin_users
           (id, email, password_hash, role, status)
         VALUES ($1, $2, $3, 'platform_owner', 'active')`,
        [adminUserId, email, passwordHash],
      );
      await client.query(
        `INSERT INTO platform_admin_bootstrap
           (singleton, admin_user_id, bootstrapped_by)
         VALUES (true, $1, $2)`,
        [adminUserId, bootstrappedBy],
      );
      await client.query(
        `INSERT INTO platform_admin_audit
           (actor_admin_user_id, action, target_type, target_id, reason,
            request_id, metadata_json)
         VALUES ($1, 'admin.bootstrap', 'platform_admin', $1, $2, $3, $4::jsonb)`,
        [adminUserId, reason, requestId, auditMetadata({ role: "platform_owner" })],
      );
      return { adminUserId };
    });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "23505"
    ) {
      throw new Error("Platform admin bootstrap already completed");
    }
    throw error;
  }
}

/**
 * Operator-only enrollment/rotation of TOTP MFA for one active platform admin.
 * Uses an owner/migration connection: it may replace recovery codes, while the
 * runtime role is limited to selecting, inserting and updating them. Secrets
 * are returned to the local operator script and never logged by this module.
 */
export async function enrollPlatformAdminMfa(
  pool: Pool,
  input: {
    adminUserId: string;
    issuer?: string;
    reason?: string;
    requestId?: string;
    recoveryCodeCount?: number;
  },
): Promise<{
  adminUserId: string;
  email: string;
  secret: string;
  otpauthUri: string;
  recoveryCodes: string[];
}> {
  const adminUserId = z.string().uuid().parse(input.adminUserId);
  const issuer = z.string().trim().min(1).max(80).parse(input.issuer ?? "Prospect Radar");
  const reason = reasonSchema.parse(input.reason ?? "Operator MFA enrollment");
  const requestId = requestIdSchema.safeParse(input.requestId ?? "").success
    ? input.requestId!
    : crypto.randomUUID();
  const recoveryCodeCount = Math.max(
    4,
    Math.min(20, Math.trunc(input.recoveryCodeCount ?? DEFAULT_RECOVERY_CODE_COUNT)),
  );

  return withPostgresContext(pool, { adminUserId }, async (client) => {
    const admin = await client.query<{ email: string; status: string }>(
      `SELECT email, status FROM platform_admin_users WHERE id = $1`,
      [adminUserId],
    );
    const row = admin.rows[0];
    if (!row || row.status !== "active") {
      throw new Error("Target active platform admin was not found");
    }
    const secret = generateTotpSecret();
    const recoveryCodes = generateRecoveryCodes(recoveryCodeCount);
    const encryptedSecret = encryptSensitive(secret);
    await client.query(
      `INSERT INTO platform_admin_mfa
         (admin_user_id, encrypted_secret, confirmed_at, last_used_step,
          created_at, updated_at)
       VALUES ($1, $2, now(), NULL, now(), now())
       ON CONFLICT (admin_user_id) DO UPDATE SET
         encrypted_secret = EXCLUDED.encrypted_secret,
         confirmed_at = now(),
         last_used_step = NULL,
         updated_at = now()`,
      [adminUserId, encryptedSecret],
    );
    await client.query(
      "DELETE FROM platform_admin_recovery_codes WHERE admin_user_id = $1",
      [adminUserId],
    );
    for (const code of recoveryCodes) {
      await client.query(
        `INSERT INTO platform_admin_recovery_codes
           (admin_user_id, code_hash, created_at)
         VALUES ($1, $2, now())`,
        [adminUserId, hashRecoveryCode(code)],
      );
    }
    await client.query(
      `INSERT INTO platform_admin_audit
         (actor_admin_user_id, action, target_type, target_id, reason,
          request_id, metadata_json)
       VALUES ($1, 'admin.mfa_enrolled', 'platform_admin', $1, $2, $3, $4::jsonb)`,
      [
        adminUserId,
        reason,
        requestId,
        auditMetadata({ method: "totp", recoveryCodeCount }),
      ],
    );
    return {
      adminUserId,
      email: row.email,
      secret,
      otpauthUri: otpauthUri(secret, row.email, issuer),
      recoveryCodes,
    };
  });
}

/**
 * Operator-only role assignment command. It requires an existing platform_owner
 * actor and writes an audit row in the same owner-role transaction. There is no
 * HTTP endpoint that can call it with runtime credentials.
 */
export async function assignPlatformAdminRole(
  pool: Pool,
  input: {
    actorAdminUserId: string;
    targetAdminUserId: string;
    role: PlatformAdminRole;
    reason: string;
    requestId?: string;
  },
): Promise<{ adminUserId: string; role: PlatformAdminRole }> {
  const role = z.enum(["platform_owner", "platform_operator"]).parse(input.role);
  const reason = reasonSchema.parse(input.reason);
  const requestId = requestIdSchema.safeParse(input.requestId ?? "").success
    ? input.requestId!
    : crypto.randomUUID();

  return withPostgresContext(
    pool,
    { adminUserId: input.actorAdminUserId },
    async (client) => {
      const actor = await client.query<{ role: PlatformAdminRole; status: string }>(
        "SELECT role, status FROM platform_admin_users WHERE id = $1",
        [input.actorAdminUserId],
      );
      if (
        !actor.rows[0] ||
        actor.rows[0].status !== "active" ||
        actor.rows[0].role !== "platform_owner"
      ) {
        throw new Error("Only an active platform_owner may assign admin roles");
      }
      const updated = await client.query<{ id: string }>(
        `UPDATE platform_admin_users
            SET role = $2, updated_at = now()
          WHERE id = $1 AND status = 'active'
          RETURNING id`,
        [input.targetAdminUserId, role],
      );
      if (!updated.rows[0]) {
        throw new Error("Target active platform admin was not found");
      }
      await client.query(
        `INSERT INTO platform_admin_audit
           (actor_admin_user_id, action, target_type, target_id, reason,
            request_id, metadata_json)
         VALUES ($1, 'admin.role_assigned', 'platform_admin', $2, $3, $4, $5::jsonb)`,
        [
          input.actorAdminUserId,
          input.targetAdminUserId,
          reason,
          requestId,
          auditMetadata({ role }),
        ],
      );
      return { adminUserId: input.targetAdminUserId, role };
    },
  );
}

function safeNumber(value: unknown): number {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
}

export async function getPlatformAdminOverview(
  pool: Pool,
  session: PlatformAdminSession,
): Promise<AdminOverview> {
  return withAdminContext(pool, session, async (client) => {
    const totalsResult = await client.query<{
      workspaceCount: string;
      suspendedWorkspaceCount: string;
      memberCount: string;
      profileCount: string;
      evidenceFileCount: string;
      evidenceItemCount: string;
      opportunityCount: string;
      jobCount: string;
      queuedJobCount: string;
      notificationCount: string;
      usageUnits: string;
    }>(
      `SELECT count(*)::text AS "workspaceCount",
              count(*) FILTER (WHERE c.status = 'suspended')::text AS "suspendedWorkspaceCount",
              COALESCE(sum(m.member_count), 0)::text AS "memberCount",
              COALESCE(sum(m.profile_count), 0)::text AS "profileCount",
              COALESCE(sum(m.evidence_file_count), 0)::text AS "evidenceFileCount",
              COALESCE(sum(m.evidence_item_count), 0)::text AS "evidenceItemCount",
              COALESCE(sum(m.opportunity_count), 0)::text AS "opportunityCount",
              COALESCE(sum(m.job_count), 0)::text AS "jobCount",
              COALESCE(sum(m.queued_job_count), 0)::text AS "queuedJobCount",
              COALESCE(sum(m.notification_count), 0)::text AS "notificationCount",
              COALESCE(sum(m.usage_units), 0)::text AS "usageUnits"
         FROM workspace_admin_metrics m
         LEFT JOIN workspace_admin_controls c ON c.workspace_id = m.workspace_id`,
    );
    const t = totalsResult.rows[0];
    const workspaceCount = safeNumber(t?.workspaceCount);
    const suspendedWorkspaceCount = safeNumber(t?.suspendedWorkspaceCount);

    const workspaceRows = await client.query<{
      workspaceId: string;
      workspaceName: string;
      workspaceCreatedAt: Date;
      workspaceUpdatedAt: Date;
      status: "active" | "suspended";
      statusReason: string | null;
      statusChangedAt: Date | null;
      memberCount: number;
      profileCount: number;
      evidenceFileCount: number;
      evidenceItemCount: number;
      opportunityCount: number;
      jobCount: number;
      queuedJobCount: number;
      notificationCount: number;
      usageUnits: string;
      quotaPeriod: "daily" | "monthly" | "total" | null;
      quotaLimitUnits: string | null;
      quotaEnabled: boolean | null;
      quotaReason: string | null;
      quotaChangedAt: Date | null;
    }>(
      `SELECT m.workspace_id AS "workspaceId",
              m.workspace_name AS "workspaceName",
              m.workspace_created_at AS "workspaceCreatedAt",
              m.workspace_updated_at AS "workspaceUpdatedAt",
              COALESCE(c.status, 'active') AS status,
              c.status_reason AS "statusReason",
              c.status_changed_at AS "statusChangedAt",
              m.member_count AS "memberCount",
              m.profile_count AS "profileCount",
              m.evidence_file_count AS "evidenceFileCount",
              m.evidence_item_count AS "evidenceItemCount",
              m.opportunity_count AS "opportunityCount",
              m.job_count AS "jobCount",
              m.queued_job_count AS "queuedJobCount",
              m.notification_count AS "notificationCount",
              m.usage_units::text AS "usageUnits",
              COALESCE(c.gemini_period, b.period) AS "quotaPeriod",
              COALESCE(c.gemini_limit_units, b.limit_units)::text AS "quotaLimitUnits",
              COALESCE(c.gemini_enabled, b.enabled) AS "quotaEnabled",
              c.quota_reason AS "quotaReason",
              c.quota_changed_at AS "quotaChangedAt"
         FROM workspace_admin_metrics m
         LEFT JOIN workspace_admin_controls c ON c.workspace_id = m.workspace_id
         LEFT JOIN LATERAL (
           SELECT gb.period, gb.limit_units, gb.enabled
             FROM gemini_budgets gb
            WHERE gb.workspace_id = m.workspace_id
              AND gb.provider = 'gemini'
            ORDER BY
              (gb.period = COALESCE(c.gemini_period, 'monthly')) DESC,
              CASE gb.period
                WHEN 'monthly' THEN 1
                WHEN 'daily' THEN 2
                ELSE 3
              END,
              gb.period
            LIMIT 1
         ) b ON true
        ORDER BY m.workspace_created_at DESC, m.workspace_id`,
    );

    return {
      service: {
        database: "ok",
        adminBoundary: isPostgresStagingAdminEnabled() ? "enabled" : "disabled",
        signup: isPostgresStagingSignupEnabled() ? "enabled" : "disabled",
        worker: isPostgresStagingWorkerEnabled() ? "enabled" : "disabled",
        discovery: isPostgresStagingDiscoveryEnabled() ? "enabled" : "disabled",
        scheduledDiscovery: isPostgresStagingScheduledDiscoveryEnabled()
          ? "enabled"
          : "disabled",
        generatedAt: new Date().toISOString(),
      },
      totals: {
        workspaceCount,
        activeWorkspaceCount: Math.max(0, workspaceCount - suspendedWorkspaceCount),
        suspendedWorkspaceCount,
        memberCount: safeNumber(t?.memberCount),
        profileCount: safeNumber(t?.profileCount),
        evidenceFileCount: safeNumber(t?.evidenceFileCount),
        evidenceItemCount: safeNumber(t?.evidenceItemCount),
        opportunityCount: safeNumber(t?.opportunityCount),
        jobCount: safeNumber(t?.jobCount),
        queuedJobCount: safeNumber(t?.queuedJobCount),
        notificationCount: safeNumber(t?.notificationCount),
        usageUnits: safeNumber(t?.usageUnits),
      },
      workspaces: workspaceRows.rows.map((row) => ({
        workspaceId: row.workspaceId,
        workspaceName: row.workspaceName,
        workspaceCreatedAt: row.workspaceCreatedAt.toISOString(),
        workspaceUpdatedAt: row.workspaceUpdatedAt.toISOString(),
        status: row.status,
        statusReason: row.statusReason,
        statusChangedAt: row.statusChangedAt?.toISOString() ?? null,
        memberCount: row.memberCount,
        profileCount: row.profileCount,
        evidenceFileCount: row.evidenceFileCount,
        evidenceItemCount: row.evidenceItemCount,
        opportunityCount: row.opportunityCount,
        jobCount: row.jobCount,
        queuedJobCount: row.queuedJobCount,
        notificationCount: row.notificationCount,
        usageUnits: safeNumber(row.usageUnits),
        quotaPeriod: row.quotaPeriod,
        quotaLimitUnits:
          row.quotaLimitUnits === null ? null : safeNumber(row.quotaLimitUnits),
        quotaEnabled: row.quotaEnabled,
        quotaReason: row.quotaReason,
        quotaChangedAt: row.quotaChangedAt?.toISOString() ?? null,
      })),
    };
  });
}

export async function listPlatformAdminAudit(
  pool: Pool,
  session: PlatformAdminSession,
  limit = 100,
): Promise<AdminAuditEntry[]> {
  const bounded = Math.max(1, Math.min(250, Math.trunc(limit)));
  return withAdminContext(pool, session, async (client) => {
    const result = await client.query<{
      id: string;
      actorAdminUserId: string;
      actorEmail: string | null;
      action: string;
      targetType: "platform_admin" | "workspace";
      targetId: string;
      reason: string;
      requestId: string;
      metadata: Record<string, unknown> | null;
      createdAt: Date;
    }>(
      `SELECT a.id,
              a.actor_admin_user_id AS "actorAdminUserId",
              u.email AS "actorEmail",
              a.action,
              a.target_type AS "targetType",
              a.target_id AS "targetId",
              a.reason,
              a.request_id AS "requestId",
              a.metadata_json AS metadata,
              a.created_at AS "createdAt"
         FROM platform_admin_audit a
         LEFT JOIN platform_admin_users u ON u.id = a.actor_admin_user_id
        ORDER BY a.created_at DESC, a.id DESC
        LIMIT $1`,
      [bounded],
    );
    return result.rows.map((row) => ({
      ...row,
      metadata: row.metadata ?? {},
      createdAt: row.createdAt.toISOString(),
    }));
  });
}

async function verifyAdminReauthentication(
  client: PoolClient,
  adminUserId: string,
  password: string,
): Promise<boolean> {
  const result = await client.query<{ passwordHash: string }>(
    `SELECT password_hash AS "passwordHash"
       FROM platform_admin_users
      WHERE id = $1 AND status = 'active'`,
    [adminUserId],
  );
  const hash = result.rows[0]?.passwordHash;
  if (!hash) return false;
  return verifyPassword(password, hash);
}

export async function suspendWorkspace(
  pool: Pool,
  session: PlatformAdminSession,
  input: {
    workspaceId: string;
    reason: string;
    confirmation: string;
    currentPassword: string;
    requestId: string;
  },
): Promise<AdminActionResult<{ workspaceId: string; status: "suspended" }>> {
  const reason = reasonSchema.parse(input.reason);
  const requestId = requestIdSchema.parse(input.requestId);
  if (input.confirmation.trim() !== "SUSPEND") {
    return { kind: "invalid_state", message: 'Type SUSPEND to confirm this action.' };
  }
  return withAdminContext(pool, session, async (client) => {
    if (!(await verifyAdminReauthentication(client, session.adminUserId, input.currentPassword))) {
      return { kind: "reauth_failed" };
    }
    const workspace = await client.query<{ workspaceName: string }>(
      'SELECT workspace_name AS "workspaceName" FROM workspace_admin_metrics WHERE workspace_id = $1',
      [input.workspaceId],
    );
    if (!workspace.rows[0]) return { kind: "not_found" };
    const previous = await client.query<{ status: "active" | "suspended" }>(
      `SELECT status FROM workspace_admin_controls
        WHERE workspace_id = $1 FOR UPDATE`,
      [input.workspaceId],
    );
    const previousStatus = previous.rows[0]?.status ?? "active";
    if (previousStatus === "suspended") {
      return { kind: "invalid_state", message: "Workspace is already suspended." };
    }
    await client.query(
      `INSERT INTO workspace_admin_controls
         (workspace_id, status, status_reason, status_changed_at, status_changed_by)
       VALUES ($1, 'suspended', $2, now(), $3)
       ON CONFLICT (workspace_id) DO UPDATE SET
         status = 'suspended',
         status_reason = EXCLUDED.status_reason,
         status_changed_at = now(),
         status_changed_by = EXCLUDED.status_changed_by,
         updated_at = now()`,
      [input.workspaceId, reason, session.adminUserId],
    );
    await client.query(
      `INSERT INTO platform_admin_audit
         (actor_admin_user_id, action, target_type, target_id, reason,
          request_id, metadata_json)
       VALUES ($1, 'workspace.suspended', 'workspace', $2, $3, $4, $5::jsonb)`,
      [
        session.adminUserId,
        input.workspaceId,
        reason,
        requestId,
        auditMetadata({ previousStatus, nextStatus: "suspended" }),
      ],
    );
    return { kind: "ok", workspaceId: input.workspaceId, status: "suspended" };
  });
}

export async function reactivateWorkspace(
  pool: Pool,
  session: PlatformAdminSession,
  input: {
    workspaceId: string;
    reason: string;
    confirmation: string;
    currentPassword: string;
    requestId: string;
  },
): Promise<AdminActionResult<{ workspaceId: string; status: "active" }>> {
  const reason = reasonSchema.parse(input.reason);
  const requestId = requestIdSchema.parse(input.requestId);
  if (input.confirmation.trim() !== "REACTIVATE") {
    return { kind: "invalid_state", message: 'Type REACTIVATE to confirm this action.' };
  }
  return withAdminContext(pool, session, async (client) => {
    if (!(await verifyAdminReauthentication(client, session.adminUserId, input.currentPassword))) {
      return { kind: "reauth_failed" };
    }
    const workspace = await client.query(
      "SELECT 1 FROM workspace_admin_metrics WHERE workspace_id = $1",
      [input.workspaceId],
    );
    if (!workspace.rows[0]) return { kind: "not_found" };
    const previous = await client.query<{ status: "active" | "suspended" }>(
      `SELECT status FROM workspace_admin_controls
        WHERE workspace_id = $1 FOR UPDATE`,
      [input.workspaceId],
    );
    if (!previous.rows[0] || previous.rows[0].status !== "suspended") {
      return { kind: "invalid_state", message: "Workspace is not suspended." };
    }
    await client.query(
      `UPDATE workspace_admin_controls
          SET status = 'active',
              status_reason = NULL,
              status_changed_at = now(),
              status_changed_by = $2,
              updated_at = now()
        WHERE workspace_id = $1`,
      [input.workspaceId, session.adminUserId],
    );
    await client.query(
      `INSERT INTO platform_admin_audit
         (actor_admin_user_id, action, target_type, target_id, reason,
          request_id, metadata_json)
       VALUES ($1, 'workspace.reactivated', 'workspace', $2, $3, $4, $5::jsonb)`,
      [
        session.adminUserId,
        input.workspaceId,
        reason,
        requestId,
        auditMetadata({ previousStatus: "suspended", nextStatus: "active" }),
      ],
    );
    return { kind: "ok", workspaceId: input.workspaceId, status: "active" };
  });
}

export async function adjustWorkspaceQuota(
  pool: Pool,
  session: PlatformAdminSession,
  input: {
    workspaceId: string;
    period: "daily" | "monthly" | "total";
    limitUnits: number;
    enabled: boolean;
    reason: string;
    confirmation: string;
    currentPassword: string;
    requestId: string;
  },
): Promise<
  AdminActionResult<{
    workspaceId: string;
    period: "daily" | "monthly" | "total";
    limitUnits: number;
    enabled: boolean;
  }>
> {
  const reason = reasonSchema.parse(input.reason);
  const requestId = requestIdSchema.parse(input.requestId);
  if (input.confirmation.trim() !== "ADJUST QUOTA") {
    return { kind: "invalid_state", message: 'Type ADJUST QUOTA to confirm this action.' };
  }
  return withAdminContext(pool, session, async (client) => {
    if (!(await verifyAdminReauthentication(client, session.adminUserId, input.currentPassword))) {
      return { kind: "reauth_failed" };
    }
    const workspace = await client.query(
      "SELECT 1 FROM workspace_admin_metrics WHERE workspace_id = $1",
      [input.workspaceId],
    );
    if (!workspace.rows[0]) return { kind: "not_found" };
    const previous = await client.query<{
      period: "daily" | "monthly" | "total" | null;
      limitUnits: string | null;
      enabled: boolean | null;
    }>(
      `SELECT COALESCE(c.gemini_period, b.period) AS period,
              COALESCE(c.gemini_limit_units, b.limit_units)::text AS "limitUnits",
              COALESCE(c.gemini_enabled, b.enabled) AS enabled
         FROM workspace_admin_metrics m
         LEFT JOIN workspace_admin_controls c ON c.workspace_id = m.workspace_id
         LEFT JOIN LATERAL (
           SELECT gb.period, gb.limit_units, gb.enabled
             FROM gemini_budgets gb
            WHERE gb.workspace_id = m.workspace_id
              AND gb.provider = 'gemini'
            ORDER BY
              (gb.period = COALESCE(c.gemini_period, 'monthly')) DESC,
              CASE gb.period
                WHEN 'monthly' THEN 1
                WHEN 'daily' THEN 2
                ELSE 3
              END,
              gb.period
            LIMIT 1
         ) b ON true
        WHERE m.workspace_id = $1`,
      [input.workspaceId],
    );
    const before = previous.rows[0];
    await client.query(
      `INSERT INTO workspace_admin_controls
         (workspace_id, gemini_period, gemini_limit_units, gemini_enabled,
          quota_reason, quota_changed_at, quota_changed_by)
       VALUES ($1, $2, $3, $4, $5, now(), $6)
       ON CONFLICT (workspace_id) DO UPDATE SET
         gemini_period = EXCLUDED.gemini_period,
         gemini_limit_units = EXCLUDED.gemini_limit_units,
         gemini_enabled = EXCLUDED.gemini_enabled,
         quota_reason = EXCLUDED.quota_reason,
         quota_changed_at = now(),
         quota_changed_by = EXCLUDED.quota_changed_by,
         updated_at = now()`,
      [
        input.workspaceId,
        input.period,
        input.limitUnits,
        input.enabled,
        reason,
        session.adminUserId,
      ],
    );
    await client.query(
      `INSERT INTO gemini_budgets
         (workspace_id, provider, unit_type, period, reset_policy,
          limit_units, enabled, created_at, updated_at)
       VALUES ($1, 'gemini', 'request', $2, 'calendar_utc', $3, $4, now(), now())
       ON CONFLICT (workspace_id, provider, period) DO UPDATE SET
         limit_units = EXCLUDED.limit_units,
         enabled = EXCLUDED.enabled,
         updated_at = now()`,
      [input.workspaceId, input.period, input.limitUnits, input.enabled],
    );
    await client.query(
      `INSERT INTO platform_admin_audit
         (actor_admin_user_id, action, target_type, target_id, reason,
          request_id, metadata_json)
       VALUES ($1, 'workspace.quota_adjusted', 'workspace', $2, $3, $4, $5::jsonb)`,
      [
        session.adminUserId,
        input.workspaceId,
        reason,
        requestId,
        auditMetadata({
          previousPeriod: before?.period ?? null,
          previousLimitUnits:
            before?.limitUnits === null || before?.limitUnits === undefined
              ? null
              : safeNumber(before.limitUnits),
          previousEnabled: before?.enabled ?? null,
          period: input.period,
          limitUnits: input.limitUnits,
          enabled: input.enabled,
        }),
      ],
    );
    return {
      kind: "ok",
      workspaceId: input.workspaceId,
      period: input.period,
      limitUnits: input.limitUnits,
      enabled: input.enabled,
    };
  });
}
