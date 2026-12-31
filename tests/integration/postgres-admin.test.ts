import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import {
  bootstrapStagingOwner,
  loginWithPassword,
  resolveStagingSession,
} from "@/modules/auth/postgres";
import { hashPassword } from "@/modules/auth/password";
import {
  adjustWorkspaceQuota,
  assignPlatformAdminRole,
  bootstrapPlatformAdmin,
  enrollPlatformAdminMfa,
  getPlatformAdminOverview,
  listPlatformAdminAudit,
  loginPlatformAdmin,
  reactivateWorkspace,
  resolvePlatformAdminSession,
  suspendWorkspace,
  type PlatformAdminSession,
} from "@/modules/admin/postgres";
import { generateTotp } from "@/modules/admin/totp";
import { enqueueStagingJob } from "@/modules/jobs/postgres";
import {
  createIsolatedPostgres,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;
const ADMIN_EMAIL = "slice10-admin@example.test";
const ADMIN_PASSWORD = "Slice10-admin-passphrase-88";
const OWNER_EMAIL = "slice10-owner@example.test";
const OWNER_PASSWORD = "Slice10-owner-passphrase-77";
const SECOND_OWNER_EMAIL = "slice10-owner-b@example.test";
const SECOND_OWNER_PASSWORD = "Slice10-owner-b-passphrase-77";

describePg("PostgreSQL Slice 10 platform administration", () => {
  let isolated: IsolatedPostgres;
  let adminSession: PlatformAdminSession;
  let adminToken = "";
  let adminMfaSecret = "";
  let adminRecoveryCodes: string[] = [];
  let workspaceId = "";
  let ownerUserId = "";

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    const owner = await bootstrapStagingOwner(isolated.pool, {
      email: OWNER_EMAIL,
      password: OWNER_PASSWORD,
      workspaceName: "Slice10 customer workspace",
    });
    workspaceId = owner.workspaceId;
    ownerUserId = owner.userId;
    const admin = await bootstrapPlatformAdmin(isolated.pool, {
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      bootstrappedBy: "slice10-test-operator",
    });
    const mfa = await enrollPlatformAdminMfa(isolated.pool, {
      adminUserId: admin.adminUserId,
    });
    adminMfaSecret = mfa.secret;
    adminRecoveryCodes = mfa.recoveryCodes;
  });

  afterAll(async () => {
    await isolated.teardown();
  });

  it("bootstraps one operator-only admin, enforces MFA and audits sign-in", async () => {
    const now = new Date("2026-12-31T12:00:00.000Z");
    const validCode = generateTotp(adminMfaSecret, { now });
    const wrongCode = validCode === "000000" ? "111111" : "000000";

    const bad = await loginPlatformAdmin(isolated.pool, {
      email: ADMIN_EMAIL,
      password: "wrong-password",
      mfaCode: validCode,
      clientIp: "127.0.0.1",
      now,
    });
    expect(bad.kind).toBe("invalid");

    const badMfa = await loginPlatformAdmin(isolated.pool, {
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      mfaCode: wrongCode,
      clientIp: "127.0.0.1",
      now,
    });
    expect(badMfa.kind).toBe("invalid");

    const ok = await loginPlatformAdmin(isolated.pool, {
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      mfaCode: validCode,
      clientIp: "127.0.0.1",
      now,
    });
    expect(ok.kind).toBe("ok");
    if (ok.kind !== "ok") return;

    const replayed = await loginPlatformAdmin(isolated.pool, {
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      mfaCode: validCode,
      clientIp: "127.0.0.1",
      now,
    });
    expect(replayed.kind).toBe("invalid");

    const recovery = await loginPlatformAdmin(isolated.pool, {
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      mfaCode: adminRecoveryCodes[0],
      clientIp: "127.0.0.1",
      now,
    });
    expect(recovery.kind).toBe("ok");

    const reusedRecovery = await loginPlatformAdmin(isolated.pool, {
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      mfaCode: adminRecoveryCodes[0],
      clientIp: "127.0.0.1",
      now,
    });
    expect(reusedRecovery.kind).toBe("invalid");
    if (ok.kind !== "ok") return;
    adminToken = ok.token;
    const session = await resolvePlatformAdminSession(isolated.pool, ok.token, now);
    expect(session?.email).toBe(ADMIN_EMAIL);
    expect(session?.role).toBe("platform_owner");
    if (!session) return;
    adminSession = session;

    const audit = await listPlatformAdminAudit(isolated.pool, session);
    expect(audit.some((entry) => entry.action === "admin.bootstrap")).toBe(true);
    expect(audit.some((entry) => entry.action === "admin.signed_in")).toBe(true);

    await expect(
      bootstrapPlatformAdmin(isolated.pool, {
        email: "second-admin@example.test",
        password: ADMIN_PASSWORD,
        bootstrappedBy: "attacker",
      }),
    ).rejects.toThrow(/already completed/i);
  });

  it("keeps customer and admin sessions separate", async () => {
    const customer = await loginWithPassword(isolated.pool, {
      identifier: OWNER_EMAIL,
      password: OWNER_PASSWORD,
      clientIp: "127.0.0.1",
    });
    expect(customer.kind).toBe("ok");
    if (customer.kind !== "ok") return;
    expect(await resolvePlatformAdminSession(isolated.pool, customer.token)).toBeNull();
    expect(await resolveStagingSession(isolated.pool, adminToken)).toBeNull();
  });

  it("requires confirmation and re-authentication, audits changes and blocks suspended jobs", async () => {
    const wrongConfirmation = await suspendWorkspace(isolated.pool, adminSession, {
      workspaceId,
      reason: "Abuse investigation",
      confirmation: "suspend",
      currentPassword: ADMIN_PASSWORD,
      requestId: "slice10-req-confirm",
    });
    expect(wrongConfirmation.kind).toBe("invalid_state");

    const wrongPassword = await suspendWorkspace(isolated.pool, adminSession, {
      workspaceId,
      reason: "Abuse investigation",
      confirmation: "SUSPEND",
      currentPassword: "wrong-password",
      requestId: "slice10-req-reauth",
    });
    expect(wrongPassword.kind).toBe("reauth_failed");

    const suspended = await suspendWorkspace(isolated.pool, adminSession, {
      workspaceId,
      reason: "Abuse investigation",
      confirmation: "SUSPEND",
      currentPassword: ADMIN_PASSWORD,
      requestId: "slice10-req-suspend",
    });
    expect(suspended.kind).toBe("ok");

    const blockedJob = await enqueueStagingJob(
      isolated.pool,
      { workspaceId, userId: ownerUserId },
      { kind: "slice10.check", payload: {}, dedupeKey: "slice10-blocked" },
    ).catch((error) => error);
    expect((blockedJob as { code?: string }).code).toBe("WORKSPACE_SUSPENDED");

    const overview = await getPlatformAdminOverview(isolated.pool, adminSession);
    const serialized = JSON.stringify(overview);
    expect(overview.totals.suspendedWorkspaceCount).toBe(1);
    expect(serialized).not.toContain(OWNER_EMAIL);
    expect(serialized).not.toContain(ADMIN_PASSWORD);
    expect(serialized).not.toContain("password");

    const reactivated = await reactivateWorkspace(isolated.pool, adminSession, {
      workspaceId,
      reason: "Investigation complete",
      confirmation: "REACTIVATE",
      currentPassword: ADMIN_PASSWORD,
      requestId: "slice10-req-reactivate",
    });
    expect(reactivated.kind).toBe("ok");

    const quota = await adjustWorkspaceQuota(isolated.pool, adminSession, {
      workspaceId,
      period: "monthly",
      limitUnits: 250,
      enabled: true,
      reason: "Approved staging quota",
      confirmation: "ADJUST QUOTA",
      currentPassword: ADMIN_PASSWORD,
      requestId: "slice10-req-quota",
    });
    expect(quota.kind).toBe("ok");

    const audit = await listPlatformAdminAudit(isolated.pool, adminSession);
    for (const action of ["workspace.suspended", "workspace.reactivated", "workspace.quota_adjusted"]) {
      expect(audit.some((entry) => entry.action === action)).toBe(true);
    }
    const suspendedEntry = audit.find((entry) => entry.action === "workspace.suspended");
    expect(suspendedEntry).toMatchObject({
      actorAdminUserId: adminSession.adminUserId,
      targetType: "workspace",
      targetId: workspaceId,
      reason: "Abuse investigation",
      requestId: "slice10-req-suspend",
    });
  });

  it("assigns roles only from an active platform_owner and audits the change", async () => {
    const targetId = crypto.randomUUID();
    const passwordHash = await hashPassword(ADMIN_PASSWORD);
    await isolated.pool.query(
      `INSERT INTO platform_admin_users (id, email, password_hash, role, status)
       VALUES ($1, $2, $3, 'platform_operator', 'active')`,
      [targetId, "slice10-operator@example.test", passwordHash],
    );

    await expect(
      assignPlatformAdminRole(isolated.pool, {
        actorAdminUserId: ownerUserId,
        targetAdminUserId: targetId,
        role: "platform_owner",
        reason: "Customer should not promote",
        requestId: "slice10-req-assign-denied",
      }),
    ).rejects.toThrow(/platform_owner/i);

    const assigned = await assignPlatformAdminRole(isolated.pool, {
      actorAdminUserId: adminSession.adminUserId,
      targetAdminUserId: targetId,
      role: "platform_owner",
      reason: "Approved second owner",
      requestId: "slice10-req-assign",
    });
    expect(assigned).toEqual({ adminUserId: targetId, role: "platform_owner" });

    const audit = await listPlatformAdminAudit(isolated.pool, adminSession);
    const entry = audit.find((item) => item.action === "admin.role_assigned");
    expect(entry).toMatchObject({
      actorAdminUserId: adminSession.adminUserId,
      targetType: "platform_admin",
      targetId,
      reason: "Approved second owner",
      requestId: "slice10-req-assign",
      metadata: { role: "platform_owner" },
    });
  });

  it("suspends one customer without blocking the other and retains isolated data", async () => {
    const second = await bootstrapStagingOwner(isolated.pool, {
      email: SECOND_OWNER_EMAIL,
      password: SECOND_OWNER_PASSWORD,
      workspaceName: "Slice10 second customer workspace",
    });
    const enqueueB = async () =>
      enqueueStagingJob(
        isolated.pool,
        { workspaceId: second.workspaceId, userId: second.userId },
        {
          kind: "slice10.check",
          payload: {},
          dedupeKey: `slice10-b-${crypto.randomUUID()}`,
        },
      );

    const suspended = await suspendWorkspace(isolated.pool, adminSession, {
      workspaceId,
      reason: "Two-customer isolation check",
      confirmation: "SUSPEND",
      currentPassword: ADMIN_PASSWORD,
      requestId: "slice10-req-suspend-ab",
    });
    expect(suspended.kind).toBe("ok");

    try {
      // The suspended workspace cannot gain members or start integrations.
      const membership = await isolated.pool
        .query(
          `INSERT INTO workspace_memberships (workspace_id, user_id, role)
           VALUES ($1, $2, 'member')`,
          [workspaceId, second.userId],
        )
        .catch((error) => error);
      expect((membership as { code?: string }).code).toBe("23514");
      expect(String((membership as Error).message)).toMatch(/suspended/i);

      const integration = await isolated.pool
        .query(
          `INSERT INTO box_oauth_states
             (id, workspace_id, user_id, state_hash, encrypted_code_verifier,
              token_key_id, redirect_uri, scopes_json, expires_at, created_at)
           VALUES ($1, $2, $3, $4, 'encrypted', 'key-1',
                   'http://localhost/callback', '[]'::jsonb, now(), now())`,
          [
            crypto.randomUUID(),
            workspaceId,
            ownerUserId,
            `state-${crypto.randomUUID()}`,
          ],
        )
        .catch((error) => error);
      expect((integration as { code?: string }).code).toBe("23514");
      expect(String((integration as Error).message)).toMatch(/suspended/i);

      // Existing tenant data is retained rather than deleted.
      const retained = await isolated.pool.query(
        "SELECT 1 FROM workspaces WHERE id = $1",
        [workspaceId],
      );
      expect(retained.rowCount).toBe(1);

      // Workspace B is unaffected and can still enqueue work.
      const jobB = await enqueueB();
      expect(jobB.job.id).toBeTruthy();
      expect(jobB.created).toBe(true);

      const overview = await getPlatformAdminOverview(isolated.pool, adminSession);
      expect(
        overview.workspaces.find((w) => w.workspaceId === workspaceId)?.status,
      ).toBe("suspended");
      expect(
        overview.workspaces.find((w) => w.workspaceId === second.workspaceId)?.status,
      ).toBe("active");
      const serialized = JSON.stringify(overview);
      expect(serialized).not.toContain(OWNER_EMAIL);
      expect(serialized).not.toContain(SECOND_OWNER_EMAIL);
      expect(serialized).not.toContain(OWNER_PASSWORD);
      expect(serialized).not.toContain(SECOND_OWNER_PASSWORD);
    } finally {
      const reactivated = await reactivateWorkspace(isolated.pool, adminSession, {
        workspaceId,
        reason: "Two-customer check complete",
        confirmation: "REACTIVATE",
        currentPassword: ADMIN_PASSWORD,
        requestId: "slice10-req-reactivate-ab",
      });
      expect(reactivated.kind).toBe("ok");
    }
  });
});
