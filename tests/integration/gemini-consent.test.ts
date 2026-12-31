import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { closePostgresStagingPool } from "@/db/postgres/pool";
import { GET as geminiGET } from "@/app/api/stage/gemini/route";
import { POST as consentPOST } from "@/app/api/stage/gemini/consent/route";
import { POST as extractionPOST } from "@/app/api/stage/gemini/profile-extraction/route";
import {
  STAGE_CSRF_COOKIE,
  STAGE_SESSION_COOKIE,
  bootstrapStagingOwner,
  loginWithPassword,
  resolveStagingSession,
} from "@/modules/auth/postgres";
import type { GeminiTransport } from "@/integrations/gemini";
import {
  extractStagingProfileWithGemini,
  getGeminiStatus,
  recordGeminiConsent,
  setStagingGeminiBudget,
} from "@/modules/gemini/postgres";
import {
  GEMINI_CONSENT_POLICY_VERSION,
  type StagingGeminiRuntime,
} from "@/modules/gemini/runtime";
import {
  createIsolatedPostgres,
  createRuntimePostgresRole,
  restrictGeminiRuntimePrivileges,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
  type RuntimePostgresRole,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;
const PASSWORD = "Slice8-consent-horse-battery-91";
const CSRF = "slice8-consent-csrf-token";

function fakeTransport(onCall?: () => void): GeminiTransport {
  return {
    async generate() {
      onCall?.();
      return {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    facts: [
                      {
                        type: "summary",
                        key: "profile_summary",
                        value: "A model-assisted summary.",
                        confidence: 0.8,
                      },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      };
    },
  };
}

function fakeRuntime(transport: GeminiTransport): StagingGeminiRuntime {
  return {
    model: "gemini-test",
    routePath: "v1beta/models/gemini-test:generateContent",
    mode: "test-double",
    connector: {
      name: "gemini",
      state: "connected",
      baseUrl: "http://127.0.0.1/gemini-test",
      allowedOperations: ["generate"],
    },
    transport,
  };
}

async function createOwner(
  bootstrapPool: Pool,
  runtimePool: Pool,
  label: string,
) {
  const email = `gemini-consent-${label}-${randomUUID()}@example.test`;
  await bootstrapStagingOwner(bootstrapPool, {
    email,
    password: PASSWORD,
    workspaceName: `Gemini consent ${label}`,
  });
  const login = await loginWithPassword(runtimePool, {
    identifier: email,
    password: PASSWORD,
    clientIp: "203.0.113.90",
  });
  if (login.kind !== "ok") throw new Error("Could not log in consent fixture");
  const session = await resolveStagingSession(runtimePool, login.token);
  if (!session) throw new Error("Could not resolve consent session");
  await bootstrapPool.query(
    `INSERT INTO profiles (id, workspace_id, updated_at)
     VALUES ($1, $2, now())
     ON CONFLICT (workspace_id) DO NOTHING`,
    [randomUUID(), session.workspaceId],
  );
  return { session, token: login.token };
}

function request(path: string, token: string, method = "GET", body?: unknown) {
  return new Request(`http://localhost${path}`, {
    method,
    headers: {
      origin: "http://localhost",
      "content-type": "application/json",
      "x-csrf-token": CSRF,
      cookie: `${STAGE_SESSION_COOKIE}=${token}; ${STAGE_CSRF_COOKIE}=${CSRF}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describePg("PostgreSQL Slice 8 consent and policy gating", () => {
  let isolated: IsolatedPostgres;
  let runtime: RuntimePostgresRole;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    runtime = await createRuntimePostgresRole(isolated);
    await restrictGeminiRuntimePrivileges(isolated, runtime);
    process.env.POSTGRES_STAGING_ENABLED = "true";
    process.env.POSTGRES_STAGING_DATABASE_URL = runtime.connectionString;
    process.env.POSTGRES_STAGING_TEST_SCHEMA = isolated.schema;
    process.env.GEMINI_STAGING_ENABLED = "true";
    process.env.GEMINI_STAGING_LIVE_ENABLED = "false";
    process.env.GEMINI_STAGING_TEST_DOUBLE = "false";
    process.env.STAGE_AUTH_PUBLIC_URL = "http://localhost:3000";
  });

  afterAll(async () => {
    delete process.env.POSTGRES_STAGING_ENABLED;
    delete process.env.POSTGRES_STAGING_DATABASE_URL;
    delete process.env.POSTGRES_STAGING_TEST_SCHEMA;
    delete process.env.GEMINI_STAGING_ENABLED;
    delete process.env.GEMINI_STAGING_LIVE_ENABLED;
    delete process.env.GEMINI_STAGING_TEST_DOUBLE;
    delete process.env.STAGE_AUTH_PUBLIC_URL;
    await closePostgresStagingPool();
    if (runtime) await runtime.teardown();
    if (isolated) await isolated.teardown();
  });

  it("requires current consent and blocks calls immediately after withdrawal", async () => {
    const owner = await createOwner(isolated.pool, runtime.pool, "withdraw");
    await setStagingGeminiBudget(isolated.pool, owner.session, {
      daily: 3,
      monthly: 3,
      total: 3,
      enabled: true,
    });
    let calls = 0;
    const run = () =>
      extractStagingProfileWithGemini(
        runtime.pool,
        owner.session,
        fakeRuntime(fakeTransport(() => (calls += 1))),
        {
          description: "I build reliable PostgreSQL reporting workflows.",
          requestId: randomUUID(),
        },
      );

    await expect(run()).rejects.toMatchObject({ code: "CONSENT_REQUIRED" });
    expect(calls).toBe(0);

    await recordGeminiConsent(
      runtime.pool,
      owner.session,
      "grant",
      GEMINI_CONSENT_POLICY_VERSION,
    );
    await expect(run()).resolves.toMatchObject({ replayed: false });
    expect(calls).toBe(1);

    await recordGeminiConsent(
      runtime.pool,
      owner.session,
      "withdraw",
      GEMINI_CONSENT_POLICY_VERSION,
    );
    await expect(run()).rejects.toMatchObject({ code: "CONSENT_REQUIRED" });
    expect(calls).toBe(1);
    const status = await getGeminiStatus(runtime.pool, owner.session);
    expect(status.consent?.status).toBe("withdrawn");
    expect(status.consent?.current).toBe(false);
    expect(status.blockedReason).toBe("CONSENT_REQUIRED");
  });

  it("requires a fresh grant when the policy version changes and records history", async () => {
    const owner = await createOwner(isolated.pool, runtime.pool, "policy");
    await setStagingGeminiBudget(isolated.pool, owner.session, {
      daily: 2,
      monthly: 2,
      total: 2,
      enabled: true,
    });
    await recordGeminiConsent(
      runtime.pool,
      owner.session,
      "grant",
      GEMINI_CONSENT_POLICY_VERSION,
    );
    await isolated.pool.query(
      `INSERT INTO gemini_consents
         (workspace_id, user_id, provider, purpose, policy_version, policy_text, status)
       VALUES ($1, $2, 'gemini', 'profile_extraction', 'gemini-profile-old', 'old policy', 'granted')`,
      [owner.session.workspaceId, owner.session.userId],
    );
    const stale = await getGeminiStatus(runtime.pool, owner.session);
    expect(stale.consent?.current).toBe(false);
    expect(stale.blockedReason).toBe("CONSENT_REQUIRED");

    await recordGeminiConsent(
      runtime.pool,
      owner.session,
      "grant",
      GEMINI_CONSENT_POLICY_VERSION,
    );
    const current = await getGeminiStatus(runtime.pool, owner.session);
    expect(current.consent?.current).toBe(true);
    const history = await isolated.pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM gemini_consents WHERE workspace_id = $1",
      [owner.session.workspaceId],
    );
    expect(Number(history.rows[0]?.count)).toBe(3);
  });

  it("keeps A and B consent records isolated through real routes", async () => {
    const a = await createOwner(isolated.pool, runtime.pool, "a");
    const b = await createOwner(isolated.pool, runtime.pool, "b");
    await setStagingGeminiBudget(isolated.pool, a.session, {
      daily: 2,
      monthly: 2,
      total: 2,
      enabled: true,
    });
    await recordGeminiConsent(
      runtime.pool,
      a.session,
      "grant",
      GEMINI_CONSENT_POLICY_VERSION,
    );

    const aResponse = await geminiGET(request("/api/stage/gemini", a.token));
    expect(aResponse.status).toBe(200);
    expect((await aResponse.json()).consent.current).toBe(true);

    const bResponse = await geminiGET(request("/api/stage/gemini", b.token));
    expect(bResponse.status).toBe(200);
    const bStatus = await bResponse.json();
    expect(bStatus.consent).toBeNull();
    expect(bStatus.blockedReason).toBe("CONSENT_REQUIRED");

    const stale = await consentPOST(
      request("/api/stage/gemini/consent", b.token, "POST", {
        action: "grant",
        policyVersion: "gemini-profile-old",
      }),
    );
    expect(stale.status).toBe(409);

    const bGrant = await consentPOST(
      request("/api/stage/gemini/consent", b.token, "POST", {
        action: "grant",
        policyVersion: GEMINI_CONSENT_POLICY_VERSION,
      }),
    );
    expect(bGrant.status).toBe(200);
    const aAfter = await (await geminiGET(request("/api/stage/gemini", a.token))).json();
    const bAfter = await (await geminiGET(request("/api/stage/gemini", b.token))).json();
    expect(aAfter.consent.current).toBe(true);
    expect(bAfter.consent.current).toBe(true);
    expect(aAfter.consent.id).not.toBe(bAfter.consent.id);
  });

  it("does not call the transport when the staging feature flag is off", async () => {
    const owner = await createOwner(isolated.pool, runtime.pool, "disabled");
    await setStagingGeminiBudget(isolated.pool, owner.session, {
      daily: 2,
      monthly: 2,
      total: 2,
      enabled: true,
    });
    await recordGeminiConsent(
      runtime.pool,
      owner.session,
      "grant",
      GEMINI_CONSENT_POLICY_VERSION,
    );
    process.env.GEMINI_STAGING_ENABLED = "false";
    let calls = 0;
    try {
      await expect(
        extractStagingProfileWithGemini(
          runtime.pool,
          owner.session,
          fakeRuntime(fakeTransport(() => (calls += 1))),
          {
            description: "I build reliable PostgreSQL reporting workflows.",
            requestId: randomUUID(),
          },
        ),
      ).rejects.toMatchObject({ code: "FEATURE_DISABLED" });
      expect(calls).toBe(0);
    } finally {
      process.env.GEMINI_STAGING_ENABLED = "true";
    }
  });

  it("never calls fetch for disabled flags or allowlist mismatches and accepts the test double without network access", async () => {
    const owner = await createOwner(isolated.pool, runtime.pool, "flags");
    await setStagingGeminiBudget(isolated.pool, owner.session, {
      daily: 2,
      monthly: 2,
      total: 2,
      enabled: true,
    });
    await recordGeminiConsent(
      runtime.pool,
      owner.session,
      "grant",
      GEMINI_CONSENT_POLICY_VERSION,
    );

    const envKeys = [
      "GEMINI_STAGING_ENABLED",
      "GEMINI_STAGING_LIVE_ENABLED",
      "GEMINI_STAGING_TEST_DOUBLE",
      "PROSPECT_RADAR_GEMINI_MODEL",
      "PROSPECT_RADAR_GEMINI_GENERATE_PATH",
      "GEMINI_STAGING_ALLOWED_MODELS",
      "GEMINI_STAGING_ALLOWED_ROUTE_PATHS",
    ] as const;
    const previous = new Map(envKeys.map((key) => [key, process.env[key]]));
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("unexpected network call"));

    const model = "gemini-test";
    const routePath = "v1beta/models/gemini-test:generateContent";
    const setEnv = (overrides: Partial<Record<(typeof envKeys)[number], string>>) => {
      process.env.GEMINI_STAGING_ENABLED = "true";
      process.env.GEMINI_STAGING_LIVE_ENABLED = "false";
      process.env.GEMINI_STAGING_TEST_DOUBLE = "false";
      process.env.PROSPECT_RADAR_GEMINI_MODEL = model;
      process.env.PROSPECT_RADAR_GEMINI_GENERATE_PATH = routePath;
      process.env.GEMINI_STAGING_ALLOWED_MODELS = model;
      process.env.GEMINI_STAGING_ALLOWED_ROUTE_PATHS = routePath;
      for (const [key, value] of Object.entries(overrides)) {
        if (value !== undefined) process.env[key] = value;
      }
    };
    const call = (requestId = `flags-${randomUUID()}`) =>
      extractionPOST(
        request("/api/stage/gemini/profile-extraction", owner.token, "POST", {
          description: "I build reliable PostgreSQL reporting workflows.",
          requestId,
        }),
      );

    try {
      setEnv({ GEMINI_STAGING_ENABLED: "false" });
      let response = await call();
      expect(response.status).toBe(409);
      expect((await response.json()).code).toBe("FEATURE_DISABLED");
      expect(fetchSpy).not.toHaveBeenCalled();

      setEnv({ GEMINI_STAGING_LIVE_ENABLED: "false" });
      response = await call();
      expect(response.status).toBe(503);
      expect((await response.json()).code).toBe("MODEL_UNAVAILABLE");
      expect(fetchSpy).not.toHaveBeenCalled();

      setEnv({
        GEMINI_STAGING_LIVE_ENABLED: "true",
        GEMINI_STAGING_ALLOWED_MODELS: "gemini-not-approved",
      });
      response = await call();
      expect(response.status).toBe(503);
      expect((await response.json()).error).toContain("allowlist");
      expect(fetchSpy).not.toHaveBeenCalled();

      setEnv({
        GEMINI_STAGING_LIVE_ENABLED: "true",
        GEMINI_STAGING_ALLOWED_ROUTE_PATHS: "v1beta/models/other:generateContent",
      });
      response = await call();
      expect(response.status).toBe(503);
      expect((await response.json()).error).toContain("allowlist");
      expect(fetchSpy).not.toHaveBeenCalled();

      setEnv({ GEMINI_STAGING_TEST_DOUBLE: "true" });
      response = await call();
      expect(response.status).toBe(201);
      const body = await response.json();
      expect(body.replayed).toBe(false);
      expect(body.usage).toMatchObject({
        status: "completed",
        units: 1,
        remainingUnits: 1,
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
      for (const key of envKeys) {
        const value = previous.get(key);
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
