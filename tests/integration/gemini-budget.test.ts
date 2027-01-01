import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { closePostgresStagingPool } from "@/db/postgres/pool";
import { POST as extractionPOST } from "@/app/api/gemini/profile-extraction/route";
import type { GeminiTransport } from "@/integrations/gemini";
import {
  STAGE_CSRF_COOKIE,
  STAGE_SESSION_COOKIE,
  bootstrapStagingOwner,
  loginWithPassword,
  resolveStagingSession,
} from "@/modules/auth/postgres";
import {
  extractStagingProfileWithGemini,
  getGeminiLedgerTotals,
  getGeminiStatus,
  recordGeminiConsent,
  setStagingGeminiBudget,
} from "@/modules/gemini/postgres";
import {
  GEMINI_CONSENT_POLICY_VERSION,
  type StagingGeminiRuntime,
} from "@/modules/gemini/runtime";
import { listStagingProfileFacts } from "@/modules/profile/postgres";
import {
  createIsolatedPostgres,
  createRuntimePostgresRole,
  restrictGeminiRuntimePrivileges,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
  type RuntimePostgresRole,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;
const PASSWORD = "Slice8-budget-horse-battery-91";
const CSRF = "slice8-budget-csrf-token";

function request(path: string, token: string, body: unknown) {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: {
      origin: "http://localhost",
      "content-type": "application/json",
      "x-csrf-token": CSRF,
      cookie: `${STAGE_SESSION_COOKIE}=${token}; ${STAGE_CSRF_COOKIE}=${CSRF}`,
    },
    body: JSON.stringify(body),
  });
}

function responseOutput() {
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
}

function runtimeWith(
  generate: GeminiTransport["generate"],
  onCall?: () => void,
): StagingGeminiRuntime {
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
    transport: {
      async generate(connector, request) {
        onCall?.();
        return generate(connector, request);
      },
    },
  };
}

async function createOwner(
  bootstrapPool: Pool,
  runtimePool: Pool,
  label: string,
) {
  const email = `gemini-budget-${label}-${randomUUID()}@example.test`;
  await bootstrapStagingOwner(bootstrapPool, {
    email,
    password: PASSWORD,
    workspaceName: `Gemini budget ${label}`,
  });
  const login = await loginWithPassword(runtimePool, {
    identifier: email,
    password: PASSWORD,
    clientIp: "203.0.113.91",
  });
  if (login.kind !== "ok") throw new Error("Could not log in budget fixture");
  const session = await resolveStagingSession(runtimePool, login.token);
  if (!session) throw new Error("Could not resolve budget session");
  await bootstrapPool.query(
    `INSERT INTO profiles (id, workspace_id, updated_at)
     VALUES ($1, $2, now())
     ON CONFLICT (workspace_id) DO NOTHING`,
    [randomUUID(), session.workspaceId],
  );
  return { session, token: login.token };
}

async function setupConsentAndBudget(
  bootstrapPool: Pool,
  runtimePool: Pool,
  owner: Awaited<ReturnType<typeof createOwner>>,
  limitUnits: number,
  limits: { daily: number; monthly: number; total: number } = {
    daily: limitUnits,
    monthly: limitUnits,
    total: limitUnits,
  },
) {
  await setStagingGeminiBudget(bootstrapPool, owner.session, {
    ...limits,
    enabled: true,
  });
  await recordGeminiConsent(
    runtimePool,
    owner.session,
    "grant",
    GEMINI_CONSENT_POLICY_VERSION,
  );
}

describePg("PostgreSQL Slice 8 budgets, reservations and idempotency", () => {
  let isolated: IsolatedPostgres;
  let runtime: RuntimePostgresRole;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    runtime = await createRuntimePostgresRole(isolated);
    await restrictGeminiRuntimePrivileges(isolated, runtime);
    process.env.POSTGRES_STAGING_DATABASE_URL = runtime.connectionString;
    process.env.POSTGRES_STAGING_TEST_SCHEMA = isolated.schema;
    process.env.GEMINI_STAGING_ENABLED = "true";
    process.env.GEMINI_STAGING_LIVE_ENABLED = "false";
    process.env.GEMINI_STAGING_TEST_DOUBLE = "false";
    process.env.STAGE_AUTH_PUBLIC_URL = "http://localhost:3000";
  });

  afterAll(async () => {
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

  it("blocks when no budget is configured and never calls the provider", async () => {
    const owner = await createOwner(isolated.pool, runtime.pool, "no-budget");
    await recordGeminiConsent(
      runtime.pool,
      owner.session,
      "grant",
      GEMINI_CONSENT_POLICY_VERSION,
    );
    let calls = 0;
    await expect(
      extractStagingProfileWithGemini(
        runtime.pool,
        owner.session,
        runtimeWith(async () => responseOutput(), () => (calls += 1)),
        {
          description: "I build reliable PostgreSQL reporting workflows.",
          requestId: randomUUID(),
        },
      ),
    ).rejects.toMatchObject({ code: "BUDGET_NOT_CONFIGURED" });
    expect(calls).toBe(0);
    expect((await getGeminiStatus(runtime.pool, owner.session)).blockedReason).toBe(
      "BUDGET_NOT_CONFIGURED",
    );
  });

  it("enforces the limit across requests and records failed usage without a phantom completion", async () => {
    const owner = await createOwner(isolated.pool, runtime.pool, "exhaust");
    await setupConsentAndBudget(isolated.pool, runtime.pool, owner, 1);
    let calls = 0;
    const run = () =>
      extractStagingProfileWithGemini(
        runtime.pool,
        owner.session,
        runtimeWith(
          async () => {
            throw new Error(`provider failed for secret prompt ${"sk-secret"}`);
          },
          () => (calls += 1),
        ),
        {
          description: "I build reliable PostgreSQL reporting workflows.",
          requestId: randomUUID(),
        },
      );
    let providerFailure: unknown;
    try {
      await run();
    } catch (error) {
      providerFailure = error;
    }
    expect(providerFailure).toMatchObject({
      code: "MODEL_UNAVAILABLE",
      message: expect.stringContaining("Manual"),
    });
    expect((providerFailure as Error).message).not.toContain("sk-secret");
    expect(calls).toBe(1);
    const afterFailure = await getGeminiStatus(runtime.pool, owner.session);
    expect(afterFailure.budget?.usedUnits).toBe(0);
    expect(afterFailure.budget?.remainingUnits).toBe(1);
    const totals = await getGeminiLedgerTotals(runtime.pool, owner.session);
    expect(totals).toEqual([{ status: "failed", requests: 1, units: 0 }]);
    expect(await listStagingProfileFacts(runtime.pool, owner.session)).toEqual([]);

    await expect(
      extractStagingProfileWithGemini(
        runtime.pool,
        owner.session,
        runtimeWith(async () => responseOutput(), () => (calls += 1)),
        {
          description: "I build reliable PostgreSQL reporting workflows.",
          requestId: randomUUID(),
        },
      ),
    ).resolves.toMatchObject({ replayed: false });
    expect(calls).toBe(2);

    await expect(
      extractStagingProfileWithGemini(
        runtime.pool,
        owner.session,
        runtimeWith(async () => responseOutput(), () => (calls += 1)),
        {
          description: "I build reliable PostgreSQL reporting workflows.",
          requestId: randomUUID(),
        },
      ),
    ).rejects.toMatchObject({ code: "BUDGET_EXHAUSTED" });
    expect(calls).toBe(2);
  });

  it("serializes concurrent requests so only one can consume the last unit", async () => {
    const owner = await createOwner(isolated.pool, runtime.pool, "concurrent");
    await setupConsentAndBudget(isolated.pool, runtime.pool, owner, 1);
    let calls = 0;
    const slowRuntime = runtimeWith(
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return responseOutput();
      },
      () => (calls += 1),
    );
    const outcomes = await Promise.allSettled([
      extractStagingProfileWithGemini(runtime.pool, owner.session, slowRuntime, {
        description: "I build reliable PostgreSQL reporting workflows.",
        requestId: randomUUID(),
      }),
      extractStagingProfileWithGemini(runtime.pool, owner.session, slowRuntime, {
        description: "I build reliable PostgreSQL reporting workflows.",
        requestId: randomUUID(),
      }),
    ]);
    expect(calls).toBe(1);
    expect(outcomes.filter((item) => item.status === "fulfilled")).toHaveLength(1);
    const rejected = outcomes.find((item) => item.status === "rejected");
    expect(rejected?.status).toBe("rejected");
    if (rejected?.status === "rejected") {
      expect(rejected.reason).toMatchObject({ code: "BUDGET_EXHAUSTED" });
    }
    const totals = await getGeminiLedgerTotals(runtime.pool, owner.session);
    expect(totals).toEqual([{ status: "completed", requests: 1, units: 1 }]);
  });

  it("replays a completed retry without charging or calling the provider twice", async () => {
    const owner = await createOwner(isolated.pool, runtime.pool, "retry");
    await setupConsentAndBudget(isolated.pool, runtime.pool, owner, 2);
    const requestId = randomUUID();
    let calls = 0;
    const run = () =>
      extractStagingProfileWithGemini(
        runtime.pool,
        owner.session,
        runtimeWith(async () => responseOutput(), () => (calls += 1)),
        {
          description: "I build reliable PostgreSQL reporting workflows.",
          requestId,
        },
      );
    const first = await run();
    const second = await run();
    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(true);
    expect(calls).toBe(1);
    const status = await getGeminiStatus(runtime.pool, owner.session);
    expect(status.budget?.usedUnits).toBe(1);
    expect(await listStagingProfileFacts(runtime.pool, owner.session)).toHaveLength(1);
  });

  it("records cancellation as zero completed usage and keeps manual entry available", async () => {
    const owner = await createOwner(isolated.pool, runtime.pool, "cancel");
    await setupConsentAndBudget(isolated.pool, runtime.pool, owner, 1);
    const controller = new AbortController();
    controller.abort();
    await expect(
      extractStagingProfileWithGemini(
        runtime.pool,
        owner.session,
        runtimeWith(async () => {
          throw Object.assign(new Error("request was aborted"), { name: "AbortError" });
        }),
        {
          description: "I build reliable PostgreSQL reporting workflows.",
          requestId: randomUUID(),
          signal: controller.signal,
        },
      ),
    ).rejects.toMatchObject({ code: "CANCELLED" });
    const totals = await getGeminiLedgerTotals(runtime.pool, owner.session);
    expect(totals).toEqual([{ status: "cancelled", requests: 1, units: 0 }]);
    const status = await getGeminiStatus(runtime.pool, owner.session);
    expect(status.budget?.remainingUnits).toBe(1);
    expect(status.manualEntryAvailable).toBe(true);
  });

  it("isolates usage attribution and balances between A and B", async () => {
    const a = await createOwner(isolated.pool, runtime.pool, "isolation-a");
    const b = await createOwner(isolated.pool, runtime.pool, "isolation-b");
    await setupConsentAndBudget(isolated.pool, runtime.pool, a, 2);
    await setupConsentAndBudget(isolated.pool, runtime.pool, b, 2);
    await extractStagingProfileWithGemini(
      runtime.pool,
      a.session,
      runtimeWith(async () => responseOutput()),
      {
        description: "I build reliable PostgreSQL reporting workflows.",
        requestId: randomUUID(),
      },
    );
    const statusA = await getGeminiStatus(runtime.pool, a.session);
    const statusB = await getGeminiStatus(runtime.pool, b.session);
    expect(statusA.budget?.usedUnits).toBe(1);
    expect(statusB.budget?.usedUnits).toBe(0);
    expect(await getGeminiLedgerTotals(runtime.pool, b.session)).toEqual([]);
  });

  it("releases expired reservations before charging and reconciles the ledger", async () => {
    const owner = await createOwner(isolated.pool, runtime.pool, "stale");
    await setupConsentAndBudget(isolated.pool, runtime.pool, owner, 1);
    const staleRequestId = `stale-${randomUUID()}`;
    await isolated.pool.query(
      `INSERT INTO usage_ledger
         (id, workspace_id, provider, account_scope, operation, unit_type,
          units, estimated, reservation_key, run_id, status, estimated_units,
          actual_units, policy_revision, created_at, updated_at, legacy_record_json,
          request_id, model, route_path, outcome)
       VALUES ($1, $2, 'gemini', 'workspace', 'profile_extract', 'request',
               1, 1, $3, NULL, 'reserved', 1, NULL, 1,
               now() - interval '5 minutes', now() - interval '5 minutes',
               '{}'::jsonb, $3, 'gemini-test',
               'v1beta/models/gemini-test:generateContent', NULL)`,
      [randomUUID(), owner.session.workspaceId, staleRequestId],
    );

    const before = await getGeminiStatus(runtime.pool, owner.session);
    expect(before.budget?.usedUnits).toBe(0);
    expect(before.budget?.remainingUnits).toBe(1);
    const released = await isolated.pool.query<{
      status: string;
      outcome: string;
      actual_units: number;
      settled_at: Date | null;
    }>(
      `SELECT status, outcome, actual_units, settled_at
         FROM usage_ledger
        WHERE workspace_id = $1 AND request_id = $2`,
      [owner.session.workspaceId, staleRequestId],
    );
    expect(released.rows[0]).toMatchObject({
      status: "failed",
      outcome: "reservation_expired",
      actual_units: 0,
    });
    expect(released.rows[0]?.settled_at).not.toBeNull();

    const result = await extractStagingProfileWithGemini(
      runtime.pool,
      owner.session,
      runtimeWith(async () => responseOutput()),
      {
        description: "I build reliable PostgreSQL reporting workflows.",
        requestId: randomUUID(),
      },
    );
    expect(result.replayed).toBe(false);
    expect(await getGeminiLedgerTotals(runtime.pool, owner.session)).toEqual([
      { status: "completed", requests: 1, units: 1 },
      { status: "failed", requests: 1, units: 0 },
    ]);
    const after = await getGeminiStatus(runtime.pool, owner.session);
    expect(after.budget?.usedUnits).toBe(1);
    expect(after.budget?.remainingUnits).toBe(0);
  });

  it("attributes A/B routed requests through HTTP, replays idempotently and isolates exhausted budgets", async () => {
    const a = await createOwner(isolated.pool, runtime.pool, "route-a");
    const b = await createOwner(isolated.pool, runtime.pool, "route-b");
    await setupConsentAndBudget(isolated.pool, runtime.pool, a, 1);
    await setupConsentAndBudget(isolated.pool, runtime.pool, b, 1);

    const envKeys = [
      "GEMINI_STAGING_TEST_DOUBLE",
      "PROSPECT_RADAR_GEMINI_MODEL",
      "PROSPECT_RADAR_GEMINI_GENERATE_PATH",
      "GEMINI_STAGING_ALLOWED_MODELS",
      "GEMINI_STAGING_ALLOWED_ROUTE_PATHS",
    ] as const;
    const previous = new Map(
      envKeys.map((key) => [key, process.env[key]]),
    );
    process.env.GEMINI_STAGING_TEST_DOUBLE = "true";
    process.env.PROSPECT_RADAR_GEMINI_MODEL = "gemini-test";
    process.env.PROSPECT_RADAR_GEMINI_GENERATE_PATH =
      "v1beta/models/gemini-test:generateContent";
    process.env.GEMINI_STAGING_ALLOWED_MODELS = "gemini-test";
    process.env.GEMINI_STAGING_ALLOWED_ROUTE_PATHS =
      "v1beta/models/gemini-test:generateContent";

    try {
      const requestIdA = `route-a-${randomUUID()}`;
      const body = {
        description: "I build reliable PostgreSQL reporting workflows.",
        requestId: requestIdA,
      };
      const firstA = await extractionPOST(
        request("/api/gemini/profile-extraction", a.token, body),
      );
      expect(firstA.status).toBe(201);
      const firstBody = await firstA.json();
      expect(firstBody.replayed).toBe(false);
      expect(firstBody.usage).toMatchObject({
        status: "completed",
        units: 1,
        remainingUnits: 0,
      });
      expect(firstBody.facts.length).toBeGreaterThan(0);
      const factIdsA = firstBody.facts.map((fact: { id: string }) => fact.id);

      const replayA = await extractionPOST(
        request("/api/gemini/profile-extraction", a.token, body),
      );
      expect(replayA.status).toBe(200);
      const replayBody = await replayA.json();
      expect(replayBody.replayed).toBe(true);
      expect(
        replayBody.facts.map((fact: { id: string }) => fact.id),
      ).toEqual(factIdsA);

      const exhaustedA = await extractionPOST(
        request("/api/gemini/profile-extraction", a.token, {
          description: "I build reliable PostgreSQL reporting workflows.",
          requestId: `route-a-next-${randomUUID()}`,
        }),
      );
      expect(exhaustedA.status).toBe(429);
      const exhaustedBody = await exhaustedA.json();
      expect(exhaustedBody.code).toBe("BUDGET_EXHAUSTED");
      expect(exhaustedBody.manualEntryAvailable).toBe(true);

      const responseB = await extractionPOST(
        request("/api/gemini/profile-extraction", b.token, {
          description: "I build reliable PostgreSQL reporting workflows.",
          requestId: `route-b-${randomUUID()}`,
        }),
      );
      expect(responseB.status).toBe(201);
      const bodyB = await responseB.json();
      expect(bodyB.replayed).toBe(false);
      expect(bodyB.usage).toMatchObject({
        status: "completed",
        units: 1,
        remainingUnits: 0,
      });
      expect(
        bodyB.facts.some((fact: { id: string }) => factIdsA.includes(fact.id)),
      ).toBe(false);

      expect(await getGeminiLedgerTotals(runtime.pool, a.session)).toEqual([
        { status: "completed", requests: 1, units: 1 },
      ]);
      expect(await getGeminiLedgerTotals(runtime.pool, b.session)).toEqual([
        { status: "completed", requests: 1, units: 1 },
      ]);
      expect(
        (await getGeminiStatus(runtime.pool, a.session)).budget,
      ).toMatchObject({ usedUnits: 1, remainingUnits: 0 });
      expect(
        (await getGeminiStatus(runtime.pool, b.session)).budget,
      ).toMatchObject({ usedUnits: 1, remainingUnits: 0 });
    } finally {
      for (const key of envKeys) {
        const value = previous.get(key);
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it("clamps configured limits to the approved daily 20, monthly 200 and lifetime 1000 caps", async () => {
    const owner = await createOwner(isolated.pool, runtime.pool, "clamp");
    await recordGeminiConsent(
      runtime.pool,
      owner.session,
      "grant",
      GEMINI_CONSENT_POLICY_VERSION,
    );
    for (const [period, limit] of [
      ["daily", 500],
      ["monthly", 5000],
      ["total", 50000],
    ] as const) {
      await isolated.pool.query(
        `INSERT INTO gemini_budgets
           (workspace_id, provider, unit_type, period, reset_policy, limit_units, enabled)
         VALUES ($1, 'gemini', 'request', $2, 'calendar_utc', $3, true)`,
        [owner.session.workspaceId, period, limit],
      );
    }
    const clamped = await getGeminiStatus(runtime.pool, owner.session);
    expect(
      Object.fromEntries(clamped.budgets.map((item) => [item.period, item.limitUnits])),
    ).toEqual({ daily: 20, monthly: 200, total: 1000 });
    expect(clamped.blockedReason).toBeNull();

    await isolated.pool.query(
      `INSERT INTO usage_ledger
         (id, workspace_id, provider, account_scope, operation, unit_type,
          units, estimated, reservation_key, run_id, status, estimated_units,
          actual_units, policy_revision, created_at, updated_at, legacy_record_json,
          request_id, model, route_path, outcome)
       SELECT gen_random_uuid(), $1, 'gemini', 'workspace', 'profile_extract',
              'request', 1, 1, 'clamp-' || g::text, NULL, 'completed', 1, 1, 1,
              now(), now(), '{}'::jsonb, 'clamp-' || g::text, 'gemini-test',
              'v1beta/models/gemini-test:generateContent', 'completed'
         FROM generate_series(1, 20) AS g`,
      [owner.session.workspaceId],
    );
    const exhausted = await getGeminiStatus(runtime.pool, owner.session);
    expect(
      Object.fromEntries(
        exhausted.budgets.map((item) => [
          item.period,
          { used: item.usedUnits, remaining: item.remainingUnits },
        ]),
      ),
    ).toEqual({
      daily: { used: 20, remaining: 0 },
      monthly: { used: 20, remaining: 180 },
      total: { used: 20, remaining: 980 },
    });
    expect(exhausted.blockedReason).toBe("BUDGET_EXHAUSTED");
    let calls = 0;
    await expect(
      extractStagingProfileWithGemini(
        runtime.pool,
        owner.session,
        runtimeWith(async () => responseOutput(), () => (calls += 1)),
        {
          description: "I build reliable PostgreSQL reporting workflows.",
          requestId: randomUUID(),
        },
      ),
    ).rejects.toMatchObject({ code: "BUDGET_EXHAUSTED" });
    expect(calls).toBe(0);
  });

  it("exhausts the daily budget and resets it on the next UTC day while monthly and lifetime usage persist", async () => {
    const owner = await createOwner(isolated.pool, runtime.pool, "daily-reset");
    await setupConsentAndBudget(isolated.pool, runtime.pool, owner, 1, {
      daily: 1,
      monthly: 5,
      total: 10,
    });
    let calls = 0;
    const run = () =>
      extractStagingProfileWithGemini(
        runtime.pool,
        owner.session,
        runtimeWith(async () => responseOutput(), () => (calls += 1)),
        {
          description: "I build reliable PostgreSQL reporting workflows.",
          requestId: randomUUID(),
        },
      );
    await expect(run()).resolves.toMatchObject({ replayed: false });
    expect(calls).toBe(1);
    const dayExhausted = await getGeminiStatus(runtime.pool, owner.session);
    expect(
      Object.fromEntries(
        dayExhausted.budgets.map((item) => [item.period, item.remainingUnits]),
      ),
    ).toEqual({ daily: 0, monthly: 4, total: 9 });
    expect(dayExhausted.blockedReason).toBe("BUDGET_EXHAUSTED");
    await expect(run()).rejects.toMatchObject({ code: "BUDGET_EXHAUSTED" });
    expect(calls).toBe(1);

    await isolated.pool.query(
      `UPDATE usage_ledger SET created_at = now() - interval '2 days'
        WHERE workspace_id = $1`,
      [owner.session.workspaceId],
    );
    const reset = await getGeminiStatus(runtime.pool, owner.session);
    // When the daily reset crosses a UTC month boundary, the monthly counter
    // legitimately resets too. Keep the assertion honest at that boundary.
    const sameMonth = await isolated.pool.query<{ same_month: boolean }>(
      `SELECT date_trunc('month', now()) = date_trunc('month', now() - interval '2 days') AS same_month`,
    );
    const monthlyPersisted = sameMonth.rows[0]?.same_month === true;
    expect(
      Object.fromEntries(
        reset.budgets.map((item) => [item.period, item.usedUnits]),
      ),
    ).toEqual({ daily: 0, monthly: monthlyPersisted ? 1 : 0, total: 1 });
    expect(reset.blockedReason).toBeNull();
    await expect(run()).resolves.toMatchObject({ replayed: false });
    expect(calls).toBe(2);
    const after = await getGeminiStatus(runtime.pool, owner.session);
    expect(
      Object.fromEntries(after.budgets.map((item) => [item.period, item.usedUnits])),
    ).toEqual({ daily: 1, monthly: monthlyPersisted ? 2 : 1, total: 2 });
  });

  it("resets monthly usage on the next UTC month but keeps lifetime usage", async () => {
    const owner = await createOwner(isolated.pool, runtime.pool, "monthly-reset");
    await setupConsentAndBudget(isolated.pool, runtime.pool, owner, 1, {
      daily: 5,
      monthly: 1,
      total: 5,
    });
    let calls = 0;
    const run = () =>
      extractStagingProfileWithGemini(
        runtime.pool,
        owner.session,
        runtimeWith(async () => responseOutput(), () => (calls += 1)),
        {
          description: "I build reliable PostgreSQL reporting workflows.",
          requestId: randomUUID(),
        },
      );
    await expect(run()).resolves.toMatchObject({ replayed: false });
    await expect(run()).rejects.toMatchObject({ code: "BUDGET_EXHAUSTED" });
    expect(calls).toBe(1);

    await isolated.pool.query(
      `UPDATE usage_ledger
          SET created_at = (date_trunc('month', now() AT TIME ZONE 'utc')
                            - interval '2 days') AT TIME ZONE 'utc'
        WHERE workspace_id = $1`,
      [owner.session.workspaceId],
    );
    const reset = await getGeminiStatus(runtime.pool, owner.session);
    expect(
      Object.fromEntries(reset.budgets.map((item) => [item.period, item.usedUnits])),
    ).toEqual({ daily: 0, monthly: 0, total: 1 });
    expect(reset.blockedReason).toBeNull();
    await expect(run()).resolves.toMatchObject({ replayed: false });
    expect(calls).toBe(2);
    const after = await getGeminiStatus(runtime.pool, owner.session);
    expect(
      Object.fromEntries(after.budgets.map((item) => [item.period, item.usedUnits])),
    ).toEqual({ daily: 1, monthly: 1, total: 2 });
  });

  it("treats missing or disabled budget rows as not configured and never calls the provider", async () => {
    const owner = await createOwner(isolated.pool, runtime.pool, "incomplete");
    await setupConsentAndBudget(isolated.pool, runtime.pool, owner, 2);

    await isolated.pool.query(
      `UPDATE gemini_budgets SET enabled = false
        WHERE workspace_id = $1 AND provider = 'gemini' AND period = 'daily'`,
      [owner.session.workspaceId],
    );
    const disabled = await getGeminiStatus(runtime.pool, owner.session);
    expect(disabled.blockedReason).toBe("BUDGET_NOT_CONFIGURED");
    let calls = 0;
    await expect(
      extractStagingProfileWithGemini(
        runtime.pool,
        owner.session,
        runtimeWith(async () => responseOutput(), () => (calls += 1)),
        {
          description: "I build reliable PostgreSQL reporting workflows.",
          requestId: randomUUID(),
        },
      ),
    ).rejects.toMatchObject({ code: "BUDGET_NOT_CONFIGURED" });

    await isolated.pool.query(
      `DELETE FROM gemini_budgets
        WHERE workspace_id = $1 AND provider = 'gemini' AND period = 'monthly'`,
      [owner.session.workspaceId],
    );
    const missing = await getGeminiStatus(runtime.pool, owner.session);
    expect(missing.blockedReason).toBe("BUDGET_NOT_CONFIGURED");
    expect(missing.budgets.map((item) => item.period)).not.toContain("monthly");
    await expect(
      extractStagingProfileWithGemini(
        runtime.pool,
        owner.session,
        runtimeWith(async () => responseOutput(), () => (calls += 1)),
        {
          description: "I build reliable PostgreSQL reporting workflows.",
          requestId: randomUUID(),
        },
      ),
    ).rejects.toMatchObject({ code: "BUDGET_NOT_CONFIGURED" });
    expect(calls).toBe(0);
  });
});
