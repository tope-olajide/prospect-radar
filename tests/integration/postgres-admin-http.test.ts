import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import {
  closePostgresStagingPool,
  withPostgresContext,
} from "@/db/postgres/pool";
import {
  bootstrapStagingOwner,
  loginWithPassword,
} from "@/modules/auth/postgres";
import {
  ADMIN_CSRF_COOKIE,
  ADMIN_SESSION_COOKIE,
  bootstrapPlatformAdmin,
  enrollPlatformAdminMfa,
} from "@/modules/admin/postgres";
import { generateTotp } from "@/modules/admin/totp";
import { GET as csrfGET } from "@/app/api/admin/auth/csrf/route";
import { POST as loginPOST } from "@/app/api/admin/auth/login/route";
import { POST as logoutPOST } from "@/app/api/admin/auth/logout/route";
import { GET as overviewGET } from "@/app/api/admin/overview/route";
import { GET as auditGET } from "@/app/api/admin/audit/route";
import { POST as actionPOST } from "@/app/api/admin/workspaces/action/route";
import {
  createIsolatedPostgres,
  createRuntimePostgresRole,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
  type RuntimePostgresRole,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;
const ADMIN_EMAIL = "slice10-http-admin@example.test";
const ADMIN_PASSWORD = "Slice10-http-admin-passphrase-88";
const OWNER_EMAIL = "slice10-http-owner@example.test";
const OWNER_PASSWORD = "Slice10-http-owner-passphrase-77";
const ORIGIN = "http://localhost";

function setCookiePair(response: Response, name: string): string | null {
  const raw = response.headers.getSetCookie?.() ?? [];
  for (const entry of raw) {
    const pair = entry.split(";")[0]?.trim();
    if (pair?.startsWith(`${name}=`)) return pair;
  }
  const combined = response.headers.get("set-cookie");
  if (!combined) return null;
  for (const entry of combined.split(/,(?=\s*[a-zA-Z0-9_-]+=)/)) {
    const pair = entry.split(";")[0]?.trim();
    if (pair?.startsWith(`${name}=`)) return pair;
  }
  return null;
}

function jsonRequest(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    origin?: string | null;
    cookie?: string;
    csrf?: string;
    headers?: Record<string, string>;
  } = {},
): Request {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (options.origin !== null) headers.set("Origin", options.origin ?? ORIGIN);
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.csrf) headers.set("x-csrf-token", options.csrf);
  for (const [key, value] of Object.entries(options.headers ?? {})) {
    headers.set(key, value);
  }
  return new Request(`${ORIGIN}${path}`, {
    method: options.method ?? "POST",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

async function getCsrf(): Promise<{ token: string; cookie: string }> {
  const response = await csrfGET(
    new Request(`${ORIGIN}/api/admin/auth/csrf`, {
      method: "GET",
      headers: { Origin: ORIGIN },
    }),
  );
  expect(response.status).toBe(200);
  const data = (await response.json()) as { csrfToken: string };
  const cookie = setCookiePair(response, ADMIN_CSRF_COOKIE);
  expect(cookie).toBe(`${ADMIN_CSRF_COOKIE}=${data.csrfToken}`);
  return { token: data.csrfToken, cookie: cookie! };
}

describePg("PostgreSQL Slice 10 admin HTTP boundary", () => {
  let isolated: IsolatedPostgres;
  let runtime: RuntimePostgresRole;
  let workspaceId = "";
  let ownerUserId = "";
  let ownerToken = "";
  let adminUserId = "";
  let adminMfaSecret = "";
  const savedEnv: Record<string, string | undefined> = {};

  async function resetTotpStep(): Promise<void> {
    await withPostgresContext(
      isolated.pool,
      { adminUserId },
      (client) =>
        client.query(
          "UPDATE platform_admin_mfa SET last_used_step = NULL WHERE admin_user_id = $1",
          [adminUserId],
        ),
    );
  }

  function mfaCode(): string {
    return generateTotp(adminMfaSecret);
  }

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    runtime = await createRuntimePostgresRole(isolated);

    // Mirror the Slice 10 least-privilege grants.
    for (const table of [
      "platform_admin_users",
      "platform_admin_sessions",
      "platform_admin_audit",
      "platform_admin_mfa",
      "platform_admin_recovery_codes",
      "workspace_admin_controls",
      "workspace_admin_metrics",
      "gemini_budgets",
    ]) {
      await isolated.admin.query(
        `REVOKE INSERT, UPDATE, DELETE ON ${isolated.schema}.${table} FROM ${runtime.role}`,
      );
    }
    await isolated.admin.query(
      `REVOKE ALL ON ${isolated.schema}.platform_admin_bootstrap FROM ${runtime.role}`,
    );
    await isolated.admin.query(
      `GRANT SELECT ON ${isolated.schema}.platform_admin_users,
         ${isolated.schema}.workspace_admin_metrics TO ${runtime.role}`,
    );
    await isolated.admin.query(
      `GRANT SELECT, INSERT, UPDATE ON ${isolated.schema}.platform_admin_sessions,
         ${isolated.schema}.platform_admin_mfa,
         ${isolated.schema}.platform_admin_recovery_codes,
         ${isolated.schema}.workspace_admin_controls,
         ${isolated.schema}.gemini_budgets,
         ${isolated.schema}.auth_throttle TO ${runtime.role}`,
    );
    await isolated.admin.query(
      `GRANT SELECT, INSERT ON ${isolated.schema}.platform_admin_audit TO ${runtime.role}`,
    );
    await isolated.admin.query(
      `GRANT DELETE ON ${isolated.schema}.auth_throttle TO ${runtime.role}`,
    );

    const owner = await bootstrapStagingOwner(isolated.pool, {
      email: OWNER_EMAIL,
      password: OWNER_PASSWORD,
      workspaceName: "Slice10 HTTP customer workspace",
    });
    workspaceId = owner.workspaceId;
    ownerUserId = owner.userId;
    const customer = await loginWithPassword(isolated.pool, {
      identifier: OWNER_EMAIL,
      password: OWNER_PASSWORD,
      clientIp: "127.0.0.1",
    });
    if (customer.kind !== "ok") throw new Error("customer login failed");
    ownerToken = customer.token;

    const admin = await bootstrapPlatformAdmin(isolated.pool, {
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      bootstrappedBy: "slice10-http-test",
    });
    adminUserId = admin.adminUserId;
    const mfa = await enrollPlatformAdminMfa(isolated.pool, {
      adminUserId: admin.adminUserId,
    });
    adminMfaSecret = mfa.secret;

    for (const key of [
      "POSTGRES_STAGING_ENABLED",
      "POSTGRES_STAGING_DATABASE_URL",
      "POSTGRES_STAGING_TEST_SCHEMA",
      "POSTGRES_STAGING_ADMIN_ENABLED",
      "POSTGRES_STAGING_SIGNUP_ENABLED",
    ]) {
      savedEnv[key] = process.env[key];
    }
    await closePostgresStagingPool();
    process.env.POSTGRES_STAGING_ENABLED = "true";
    process.env.POSTGRES_STAGING_DATABASE_URL = runtime.connectionString;
    process.env.POSTGRES_STAGING_TEST_SCHEMA = isolated.schema;
    process.env.POSTGRES_STAGING_ADMIN_ENABLED = "true";
    process.env.POSTGRES_STAGING_SIGNUP_ENABLED = "false";
  });

  afterAll(async () => {
    await closePostgresStagingPool();
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await runtime.teardown();
    await isolated.teardown();
  });

  it("returns a neutral 404 for every admin endpoint while the boundary is disabled", async () => {
    process.env.POSTGRES_STAGING_ADMIN_ENABLED = "false";
    try {
      const csrf = await csrfGET(new Request(`${ORIGIN}/api/admin/auth/csrf`));
      const login = await loginPOST(
        jsonRequest("/api/admin/auth/login", {
          body: {
            email: ADMIN_EMAIL,
            password: ADMIN_PASSWORD,
            mfaCode: "123456",
            csrfToken: "x".repeat(32),
          },
        }),
      );
      const overview = await overviewGET(
        jsonRequest("/api/admin/overview", {
          method: "GET",
          cookie: `${ADMIN_SESSION_COOKIE}=${ownerToken}`,
        }),
      );
      const audit = await auditGET(
        jsonRequest("/api/admin/audit", { method: "GET" }),
      );
      const action = await actionPOST(
        jsonRequest("/api/admin/workspaces/action", {
          body: { action: "suspend", workspaceId },
        }),
      );
      const logout = await logoutPOST(
        jsonRequest("/api/admin/auth/logout", { body: {} }),
      );
      for (const response of [csrf, login, overview, audit, action, logout]) {
        expect(response.status).toBe(404);
        expect(await response.text()).toBe("Not found");
      }
    } finally {
      process.env.POSTGRES_STAGING_ADMIN_ENABLED = "true";
    }
  });

  it("rejects missing/wrong CSRF, cross-origin and bad credentials without issuing a session", async () => {
    const csrf = await getCsrf();
    const body = {
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      mfaCode: mfaCode(),
      csrfToken: csrf.token,
    };

    const noCsrf = await loginPOST(
      jsonRequest("/api/admin/auth/login", {
        body,
        cookie: csrf.cookie,
      }),
    );
    expect(noCsrf.status).toBe(403);

    const crossOrigin = await loginPOST(
      jsonRequest("/api/admin/auth/login", {
        body,
        cookie: csrf.cookie,
        csrf: csrf.token,
        origin: "http://evil.example",
      }),
    );
    expect(crossOrigin.status).toBe(403);

    const wrongCsrf = await loginPOST(
      jsonRequest("/api/admin/auth/login", {
        body,
        cookie: csrf.cookie,
        csrf: "0".repeat(64),
      }),
    );
    expect(wrongCsrf.status).toBe(403);

    const badPassword = await loginPOST(
      jsonRequest("/api/admin/auth/login", {
        body: { ...body, password: "wrong-password" },
        cookie: csrf.cookie,
        csrf: csrf.token,
      }),
    );
    expect(badPassword.status).toBe(401);
    expect(setCookiePair(badPassword, ADMIN_SESSION_COOKIE)).toBeNull();

    const badMfa = await loginPOST(
      jsonRequest("/api/admin/auth/login", {
        body: {
          ...body,
          mfaCode: body.mfaCode === "000000" ? "111111" : "000000",
        },
        cookie: csrf.cookie,
        csrf: csrf.token,
      }),
    );
    expect(badMfa.status).toBe(401);
    expect(setCookiePair(badMfa, ADMIN_SESSION_COOKIE)).toBeNull();

    // A customer session is not accepted by the admin boundary.
    const customerOnAdmin = await overviewGET(
      jsonRequest("/api/admin/overview", {
        method: "GET",
        cookie: `${ADMIN_SESSION_COOKIE}=${ownerToken}; pr_session=${ownerToken}`,
      }),
    );
    expect(customerOnAdmin.status).toBe(401);
    const customerOnAction = await actionPOST(
      jsonRequest("/api/admin/workspaces/action", {
        body: {
          action: "suspend",
          workspaceId,
          reason: "customer attempt",
          confirmation: "SUSPEND",
          currentPassword: OWNER_PASSWORD,
          requestId: "slice10-http-customer",
        },
        cookie: csrf.cookie,
        csrf: csrf.token,
        headers: { cookie: `pr_session=${ownerToken}` },
      }),
    );
    expect(customerOnAction.status).toBe(401);
  });

  it("logs in, serves aggregate-only overview and audit, and revokes on logout", async () => {
    await resetTotpStep();
    const csrf = await getCsrf();
    const loginRes = await loginPOST(
      jsonRequest("/api/admin/auth/login", {
        body: {
          email: ADMIN_EMAIL,
          password: ADMIN_PASSWORD,
          mfaCode: mfaCode(),
          csrfToken: csrf.token,
        },
        cookie: csrf.cookie,
        csrf: csrf.token,
      }),
    );
    expect(loginRes.status).toBe(200);
    expect(await loginRes.json()).toEqual({ ok: true, role: "platform_owner" });
    const sessionCookie = setCookiePair(loginRes, ADMIN_SESSION_COOKIE);
    expect(sessionCookie).toMatch(new RegExp(`^${ADMIN_SESSION_COOKIE}=[a-f0-9]{64}$`));

    const overviewRes = await overviewGET(
      jsonRequest("/api/admin/overview", {
        method: "GET",
        cookie: sessionCookie!,
      }),
    );
    expect(overviewRes.status).toBe(200);
    const overviewText = await overviewRes.text();
    const overview = JSON.parse(overviewText) as {
      totals: { workspaceCount: number; memberCount: number };
      workspaces: Array<{ workspaceId: string; status: string }>;
      service: { adminBoundary: string; signup: string };
    };
    expect(overview.totals.workspaceCount).toBeGreaterThanOrEqual(1);
    expect(overview.totals.memberCount).toBeGreaterThanOrEqual(1);
    expect(overview.workspaces.some((w) => w.workspaceId === workspaceId)).toBe(true);
    expect(overview.service.adminBoundary).toBe("enabled");
    expect(overview.service.signup).toBe("disabled");
    for (const forbidden of [OWNER_EMAIL, OWNER_PASSWORD, ADMIN_PASSWORD, "password"]) {
      expect(overviewText).not.toContain(forbidden);
    }
    expect(overviewText).not.toContain("email");
    expect(overviewText).not.toContain("profileFacts");

    const auditRes = await auditGET(
      jsonRequest("/api/admin/audit?limit=50", {
        method: "GET",
        cookie: sessionCookie!,
      }),
    );
    expect(auditRes.status).toBe(200);
    const audit = (await auditRes.json()) as { entries: Array<{ action: string }> };
    expect(audit.entries.some((e) => e.action === "admin.bootstrap")).toBe(true);
    expect(audit.entries.some((e) => e.action === "admin.signed_in")).toBe(true);
    expect(JSON.stringify(audit)).not.toContain(ADMIN_PASSWORD);

    const logoutNoCsrf = await logoutPOST(
      jsonRequest("/api/admin/auth/logout", {
        cookie: sessionCookie!,
        body: {},
      }),
    );
    expect(logoutNoCsrf.status).toBe(403);

    const freshCsrf = await getCsrf();
    const logoutRes = await logoutPOST(
      jsonRequest("/api/admin/auth/logout", {
        cookie: `${sessionCookie!}; ${freshCsrf.cookie}`,
        csrf: freshCsrf.token,
        body: {},
      }),
    );
    expect(logoutRes.status).toBe(200);

    const afterLogout = await overviewGET(
      jsonRequest("/api/admin/overview", {
        method: "GET",
        cookie: sessionCookie!,
      }),
    );
    expect(afterLogout.status).toBe(401);
  });

  it("runs audited workspace actions over HTTP with CSRF, confirmation and re-auth", async () => {
    await resetTotpStep();
    const csrf = await getCsrf();
    const loginRes = await loginPOST(
      jsonRequest("/api/admin/auth/login", {
        body: {
          email: ADMIN_EMAIL,
          password: ADMIN_PASSWORD,
          mfaCode: mfaCode(),
          csrfToken: csrf.token,
        },
        cookie: csrf.cookie,
        csrf: csrf.token,
      }),
    );
    expect(loginRes.status).toBe(200);
    const sessionCookie = setCookiePair(loginRes, ADMIN_SESSION_COOKIE)!;
    const actionCsrf = await getCsrf();
    const cookie = `${sessionCookie}; ${actionCsrf.cookie}`;

    const baseAction = {
      action: "suspend" as const,
      workspaceId,
      reason: "Slice10 HTTP abuse check",
      confirmation: "SUSPEND",
      currentPassword: ADMIN_PASSWORD,
    };

    const noCsrf = await actionPOST(
      jsonRequest("/api/admin/workspaces/action", { body: baseAction, cookie }),
    );
    expect(noCsrf.status).toBe(403);

    const wrongConfirmation = await actionPOST(
      jsonRequest("/api/admin/workspaces/action", {
        body: { ...baseAction, confirmation: "suspend" },
        cookie,
        csrf: actionCsrf.token,
      }),
    );
    expect(wrongConfirmation.status).toBe(409);

    const wrongPassword = await actionPOST(
      jsonRequest("/api/admin/workspaces/action", {
        body: { ...baseAction, currentPassword: "wrong-password" },
        cookie,
        csrf: actionCsrf.token,
      }),
    );
    expect(wrongPassword.status).toBe(403);

    const suspendRes = await actionPOST(
      jsonRequest("/api/admin/workspaces/action", {
        body: baseAction,
        cookie,
        csrf: actionCsrf.token,
        headers: { "x-request-id": "slice10-http-suspend" },
      }),
    );
    expect(suspendRes.status).toBe(200);
    expect(await suspendRes.json()).toMatchObject({
      ok: true,
      result: { kind: "ok", workspaceId, status: "suspended" },
    });

    const overview = await overviewGET(
      jsonRequest("/api/admin/overview", { method: "GET", cookie: sessionCookie }),
    );
    const overviewJson = (await overview.json()) as {
      workspaces: Array<{ workspaceId: string; status: string }>;
    };
    expect(
      overviewJson.workspaces.find((w) => w.workspaceId === workspaceId)?.status,
    ).toBe("suspended");

    const reactivateCsrf = await getCsrf();
    const reactivate = await actionPOST(
      jsonRequest("/api/admin/workspaces/action", {
        body: {
          action: "reactivate",
          workspaceId,
          reason: "Slice10 HTTP check complete",
          confirmation: "REACTIVATE",
          currentPassword: ADMIN_PASSWORD,
          requestId: "slice10-http-react",
        },
        cookie: `${sessionCookie}; ${reactivateCsrf.cookie}`,
        csrf: reactivateCsrf.token,
      }),
    );
    expect(reactivate.status).toBe(200);

    const audit = await auditGET(
      jsonRequest("/api/admin/audit?limit=50", { method: "GET", cookie: sessionCookie }),
    );
    const auditJson = (await audit.json()) as {
      entries: Array<{ action: string; requestId: string; targetId: string }>;
    };
    const suspended = auditJson.entries.find(
      (e) => e.action === "workspace.suspended" && e.requestId === "slice10-http-suspend",
    );
    expect(suspended?.targetId).toBe(workspaceId);
    expect(auditJson.entries.some((e) => e.action === "workspace.reactivated")).toBe(true);
  });

  it("throttles repeated failed admin logins with 429 and Retry-After", async () => {
    const email = "slice10-throttle-target@example.test";
    const csrf = await getCsrf();
    for (let attempt = 1; attempt <= 5; attempt++) {
      const res = await loginPOST(
        jsonRequest("/api/admin/auth/login", {
          body: {
            email,
            password: "wrong-password",
            mfaCode: "123456",
            csrfToken: csrf.token,
          },
          cookie: csrf.cookie,
          csrf: csrf.token,
        }),
      );
      expect(res.status).toBe(401);
      expect(setCookiePair(res, ADMIN_SESSION_COOKIE)).toBeNull();
    }
    const blocked = await loginPOST(
      jsonRequest("/api/admin/auth/login", {
        body: {
          email,
          password: "wrong-password",
          mfaCode: "123456",
          csrfToken: csrf.token,
        },
        cookie: csrf.cookie,
        csrf: csrf.token,
      }),
    );
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(setCookiePair(blocked, ADMIN_SESSION_COOKIE)).toBeNull();
  });
});
