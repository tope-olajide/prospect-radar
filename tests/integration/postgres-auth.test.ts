import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePostgresStagingPool } from "@/db/postgres/pool";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { GET as csrfGET } from "@/app/api/stage/auth/csrf/route";
import { POST as loginPOST } from "@/app/api/stage/auth/login/route";
import { POST as logoutPOST } from "@/app/api/stage/auth/logout/route";
import { GET as workspaceGET, PATCH as workspacePATCH } from "@/app/api/stage/workspace/route";
import {
  STAGE_CSRF_COOKIE,
  STAGE_SESSION_COOKIE,
  bootstrapStagingOwner,
  loginWithPassword,
  readStagingWorkspace,
  renameStagingWorkspace,
  resolveStagingSession,
  revokeStagingSession,
  type StagingSession,
} from "@/modules/auth/postgres";
import {
  createIsolatedPostgres,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;

const PASSWORD = "Slice1-staging-horse-battery-77";
const EMAIL_A = "slice1-owner-a@example.test";
const EMAIL_B = "slice1-owner-b@example.test";

function cookiesFrom(response: Response): string[] {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === "function") return headers.getSetCookie();
  const single = response.headers.get("set-cookie");
  return single ? [single] : [];
}

function cookieValue(response: Response, name: string): string | null {
  for (const raw of cookiesFrom(response)) {
    const pair = raw.split(";")[0] ?? "";
    const index = pair.indexOf("=");
    if (index > 0 && pair.slice(0, index) === name) return pair.slice(index + 1);
  }
  return null;
}

describePg("PostgreSQL staging authentication", () => {
  let isolated: IsolatedPostgres;
  let workspaceAId = "";
  let userAId = "";
  let workspaceBId = "";

  async function issueCsrf() {
    const response = await csrfGET(new Request("http://localhost/api/stage/auth/csrf"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { csrfToken: string };
    expect(cookieValue(response, STAGE_CSRF_COOKIE)).toBe(body.csrfToken);
    return {
      token: body.csrfToken,
      cookie: `${STAGE_CSRF_COOKIE}=${body.csrfToken}`,
    };
  }

  async function stageJsonRequest(
    path: string,
    options: {
      method?: string;
      body?: unknown;
      cookie?: string;
      csrfToken?: string;
      origin?: string;
    } = {},
  ) {
    const headers: Record<string, string> = {
      origin: options.origin ?? "http://localhost",
    };
    if (options.cookie) headers.cookie = options.cookie;
    if (options.csrfToken) headers["x-csrf-token"] = options.csrfToken;
    if (options.body !== undefined) headers["content-type"] = "application/json";
    return new Request(`http://localhost${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  }

  async function routeLogin(identifier: string, password = PASSWORD) {
    const csrf = await issueCsrf();
    const response = await loginPOST(
      await stageJsonRequest("/api/stage/auth/login", {
        method: "POST",
        body: { identifier, password, csrfToken: csrf.token },
        cookie: csrf.cookie,
        csrfToken: csrf.token,
      }),
    );
    return {
      response,
      cookie: response.ok
        ? `${STAGE_SESSION_COOKIE}=${cookieValue(response, STAGE_SESSION_COOKIE)}`
        : "",
    };
  }

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);

    process.env.POSTGRES_STAGING_ENABLED = "true";
    process.env.POSTGRES_STAGING_DATABASE_URL = TEST_DATABASE_URL;
    process.env.POSTGRES_STAGING_TEST_SCHEMA = isolated.schema;

    const ownerA = await bootstrapStagingOwner(isolated.pool, {
      email: EMAIL_A,
      username: "slice1-owner-a",
      password: PASSWORD,
      workspaceName: "Owner A staging workspace",
    });
    const ownerB = await bootstrapStagingOwner(isolated.pool, {
      email: EMAIL_B,
      password: PASSWORD,
      workspaceName: "Owner B staging workspace",
    });
    userAId = ownerA.userId;
    workspaceAId = ownerA.workspaceId;
    workspaceBId = ownerB.workspaceId;
  });

  afterAll(async () => {
    delete process.env.POSTGRES_STAGING_ENABLED;
    delete process.env.POSTGRES_STAGING_DATABASE_URL;
    delete process.env.POSTGRES_STAGING_TEST_SCHEMA;
    await closePostgresStagingPool();
    await isolated.teardown();
  });

  it("bootstraps one verified owner and refuses to overwrite an account", async () => {
    const owners = await isolated.pool.query<{ verified: Date | null; role: string }>(
      `SELECT u.email_verified_at AS verified, wm.role
         FROM users u
         JOIN workspace_memberships wm ON wm.user_id = u.id
        WHERE u.id = $1`,
      [userAId],
    );
    expect(owners.rows).toHaveLength(1);
    expect(owners.rows[0].role).toBe("owner");
    expect(owners.rows[0].verified).not.toBeNull();

    const scaffold = await isolated.pool.query<{ profile_count: number; onboarding_count: number }>(
      `SELECT
         (SELECT count(*)::int FROM profiles WHERE workspace_id = $1) AS profile_count,
         (SELECT count(*)::int FROM onboarding_state WHERE workspace_id = $1) AS onboarding_count`,
      [workspaceAId],
    );
    expect(scaffold.rows[0]).toEqual({ profile_count: 1, onboarding_count: 1 });

    await expect(
      bootstrapStagingOwner(isolated.pool, {
        email: EMAIL_A,
        password: "Another-strong-staging-password-9",
        workspaceName: "Must not replace",
      }),
    ).rejects.toThrow("already exists");

    await expect(
      bootstrapStagingOwner(isolated.pool, {
        email: "slice1-short-password@example.test",
        password: "short",
        workspaceName: "Must not be created",
      }),
    ).rejects.toThrow("at least 12 characters");
  });

  it("refuses a matching password when the email is not verified", async () => {
    const unverified = await bootstrapStagingOwner(isolated.pool, {
      email: "slice1-unverified@example.test",
      username: "slice1-unverified",
      password: PASSWORD,
      workspaceName: "Unverified staging workspace",
    });
    await isolated.pool.query(
      "UPDATE users SET email_verified_at = NULL WHERE id = $1",
      [unverified.userId],
    );

    const result = await loginWithPassword(isolated.pool, {
      identifier: "slice1-unverified@example.test",
      password: PASSWORD,
      clientIp: "203.0.113.30",
    });
    expect(result).toEqual({ kind: "invalid" });
  });

  it("rejects unknown logins and throttles the sixth attempt", async () => {
    const input = {
      identifier: "unknown-scenario@example.test",
      password: "Wrong-password-for-the-test",
      clientIp: "203.0.113.5",
    };
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(loginWithPassword(isolated.pool, input)).resolves.toEqual({
        kind: "invalid",
      });
    }
    const throttled = await loginWithPassword(isolated.pool, input);
    expect(throttled.kind).toBe("throttled");
  });

  it("stores only session hashes and keeps concurrent sessions independent", async () => {
    const first = await loginWithPassword(isolated.pool, {
      identifier: EMAIL_A,
      password: PASSWORD,
      clientIp: "198.51.100.10",
    });
    const second = await loginWithPassword(isolated.pool, {
      identifier: "slice1-owner-a",
      password: PASSWORD,
      clientIp: "198.51.100.10",
    });
    expect(first.kind).toBe("ok");
    expect(second.kind).toBe("ok");
    if (first.kind !== "ok" || second.kind !== "ok") return;

    const row = await isolated.pool.query<{ token_hash: string }>(
      "SELECT token_hash FROM sessions WHERE token_hash = $1",
      [createHash("sha256").update(first.token).digest("hex")],
    );
    expect(row.rows[0].token_hash).not.toBe(first.token);
    expect(row.rows[0].token_hash).toMatch(/^[a-f0-9]{64}$/);

    expect(await resolveStagingSession(isolated.pool, first.token)).not.toBeNull();
    expect(await resolveStagingSession(isolated.pool, second.token)).not.toBeNull();

    await revokeStagingSession(isolated.pool, first.token);
    expect(await resolveStagingSession(isolated.pool, first.token)).toBeNull();
    expect(await resolveStagingSession(isolated.pool, second.token)).not.toBeNull();
    expect(
      await resolveStagingSession(
        isolated.pool,
        second.token,
        new Date(Date.now() + 9 * 60 * 60 * 1000),
      ),
    ).toBeNull();
  });

  it("scopes workspace reads and renames to the session's own owner membership", async () => {
    const ownerA = await loginWithPassword(isolated.pool, {
      identifier: EMAIL_A,
      password: PASSWORD,
      clientIp: "198.51.100.20",
    });
    const ownerB = await loginWithPassword(isolated.pool, {
      identifier: EMAIL_B,
      password: PASSWORD,
      clientIp: "198.51.100.20",
    });
    expect(ownerA.kind).toBe("ok");
    expect(ownerB.kind).toBe("ok");
    if (ownerA.kind !== "ok" || ownerB.kind !== "ok") return;
    const sessionA = (await resolveStagingSession(isolated.pool, ownerA.token)) as StagingSession;
    const sessionB = (await resolveStagingSession(isolated.pool, ownerB.token)) as StagingSession;

    expect((await readStagingWorkspace(isolated.pool, sessionA))?.name).toBe(
      "Owner A staging workspace",
    );
    expect((await readStagingWorkspace(isolated.pool, sessionB))?.name).toBe(
      "Owner B staging workspace",
    );

    expect(await renameStagingWorkspace(isolated.pool, sessionA, "Renamed staging workspace"))
      .toMatchObject({ id: workspaceAId, name: "Renamed staging workspace" });
    expect(await renameStagingWorkspace(isolated.pool, sessionB, "Owner B staging workspace"))
      .toMatchObject({ id: workspaceBId, name: "Owner B staging workspace" });

    const forged: StagingSession = { ...sessionA, workspaceId: workspaceBId };
    expect(await renameStagingWorkspace(isolated.pool, forged, "Forged rename")).toBeNull();
    expect((await readStagingWorkspace(isolated.pool, sessionB))?.name).toBe(
      "Owner B staging workspace",
    );
  });

  it("enforces session, CSRF and origin boundaries at the real route handlers", async () => {
    const noSession = await workspaceGET(
      await stageJsonRequest("/api/stage/workspace"),
    );
    expect(noSession.status).toBe(401);

    const login = await routeLogin(EMAIL_A);
    expect(login.response.status).toBe(200);
    expect(login.cookie).toContain(`${STAGE_SESSION_COOKIE}=`);

    const workspace = await workspaceGET(
      await stageJsonRequest("/api/stage/workspace", { cookie: login.cookie }),
    );
    expect(workspace.status).toBe(200);
    const workspaceBody = (await workspace.json()) as {
      workspace: { id: string; name: string };
    };
    expect(workspaceBody.workspace.id).toBe(workspaceAId);

    const missingCsrf = await workspacePATCH(
      await stageJsonRequest("/api/stage/workspace", {
        method: "PATCH",
        cookie: login.cookie,
        body: { name: "Should not persist" },
      }),
    );
    expect(missingCsrf.status).toBe(403);

    const csrf = await issueCsrf();
    const maliciousOrigin = await workspacePATCH(
      await stageJsonRequest("/api/stage/workspace", {
        method: "PATCH",
        cookie: `${login.cookie}; ${csrf.cookie}`,
        csrfToken: csrf.token,
        origin: "https://attacker.invalid",
        body: { name: "Should not persist" },
      }),
    );
    expect(maliciousOrigin.status).toBe(403);

    const rename = await workspacePATCH(
      await stageJsonRequest("/api/stage/workspace", {
        method: "PATCH",
        cookie: `${login.cookie}; ${csrf.cookie}`,
        csrfToken: csrf.token,
        body: { name: "Renamed from HTTP" },
      }),
    );
    expect(rename.status).toBe(200);
    expect(await rename.json()).toMatchObject({
      workspace: { id: workspaceAId, name: "Renamed from HTTP" },
    });

    const secondLogin = await routeLogin(EMAIL_A);
    const secondWorkspace = await workspaceGET(
      await stageJsonRequest("/api/stage/workspace", { cookie: secondLogin.cookie }),
    );
    expect(secondWorkspace.status).toBe(200);
    expect(await secondWorkspace.json()).toMatchObject({
      workspace: { id: workspaceAId, name: "Renamed from HTTP" },
    });

    const logout = await logoutPOST(
      await stageJsonRequest("/api/stage/auth/logout", {
        method: "POST",
        cookie: `${login.cookie}; ${csrf.cookie}`,
        csrfToken: csrf.token,
      }),
    );
    expect(logout.status).toBe(200);
    const afterLogout = await workspaceGET(
      await stageJsonRequest("/api/stage/workspace", { cookie: login.cookie }),
    );
    expect(afterLogout.status).toBe(401);

    // A session row whose user/workspace pairing is changed after issuance
    // must stop resolving even though its token hash is unchanged.
    const changed = await routeLogin(EMAIL_A);
    expect(changed.response.status).toBe(200);
    const token = cookieValue(changed.response, STAGE_SESSION_COOKIE);
    if (!token) throw new Error("login did not issue a session cookie");
    await isolated.pool.query(
      "UPDATE sessions SET workspace_id = $2 WHERE token_hash = $1",
      [createHash("sha256").update(token).digest("hex"), workspaceBId],
    );
    const changedSession = await workspaceGET(
      await stageJsonRequest("/api/stage/workspace", { cookie: changed.cookie }),
    );
    expect(changedSession.status).toBe(401);
  }, 20_000);

  it("throttles login through the route after five failures", async () => {
    const identifier = "route-throttle@example.test";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const login = await routeLogin(identifier, "Wrong-password-for-the-route");
      expect(login.response.status).toBe(401);
    }
    const throttled = await routeLogin(identifier, "Wrong-password-for-the-route");
    expect(throttled.response.status).toBe(429);
    expect(throttled.response.headers.get("retry-after")).toBeTruthy();
  }, 20_000);

  it("returns 404 from the stage API while the staging gate is disabled", async () => {
    const previous = process.env.POSTGRES_STAGING_ENABLED;
    delete process.env.POSTGRES_STAGING_ENABLED;
    try {
      const response = await csrfGET(
        new Request("http://localhost/api/stage/auth/csrf"),
      );
      expect(response.status).toBe(404);
    } finally {
      process.env.POSTGRES_STAGING_ENABLED = previous;
    }
  });
});
