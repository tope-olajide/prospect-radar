import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { closePostgresStagingPool } from "@/db/postgres/pool";
import type { GeminiTransport } from "@/integrations/gemini";
import {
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
) {
  await setStagingGeminiBudget(bootstrapPool, owner.session, {
    limitUnits,
    period: "monthly",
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
    await expect(run()).rejects.toMatchObject({
      code: "MODEL_UNAVAILABLE",
      message: expect.stringContaining("Manual"),
    });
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
});
