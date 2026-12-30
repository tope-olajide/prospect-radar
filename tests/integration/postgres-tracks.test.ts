import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import {
  closePostgresStagingPool,
  withPostgresTransaction,
  type PostgresTenantContext,
} from "@/db/postgres/pool";
import { PUT as trackPUT } from "@/app/api/stage/tracks/[type]/route";
import {
  STAGE_CSRF_COOKIE,
  STAGE_SESSION_COOKIE,
  loginWithPassword,
  resolveStagingSession,
  type StagingSession,
} from "@/modules/auth/postgres";
import {
  registerWithEmail,
  verifyEmailToken,
} from "@/modules/auth/registration";
import type {
  AuthEmailAdapter,
  AuthEmailMessage,
} from "@/modules/auth/email-delivery";
import {
  listStagingTracks,
  upsertStagingTrack,
  type StagingTrackType,
} from "@/modules/tracks/postgres";
import {
  defaultScoringWeights,
  parseTrackPreferences,
  trackWriteSchema,
  type DiscoveryTrackType,
} from "@/modules/tracks/schema";
import { getStagingOnboardingState } from "@/modules/onboarding/postgres";
import {
  createIsolatedPostgres,
  createRuntimePostgresRole,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
  type RuntimePostgresRole,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;
const PASSWORD = "Slice6-track-horse-battery-88";

function captureEmail(): { adapter: AuthEmailAdapter; messages: AuthEmailMessage[] } {
  const messages: AuthEmailMessage[] = [];
  return {
    messages,
    adapter: { name: "test", async deliver(message) { messages.push(message); } },
  };
}

async function createVerifiedLogin(
  pool: Pool,
  email: string,
  clientIp: string,
): Promise<{ session: StagingSession; token: string }> {
  const mailbox = captureEmail();
  const registration = await registerWithEmail(pool, {
    email,
    password: PASSWORD,
    clientIp,
    adapter: mailbox.adapter,
  });
  if (registration.kind !== "created") throw new Error("registration failed");
  const message = mailbox.messages[0];
  const verified = await verifyEmailToken(pool, {
    token: new URL(message.link).searchParams.get("token") ?? "",
    now: new Date(),
  });
  if (verified.kind !== "verified") throw new Error("verification failed");
  const login = await loginWithPassword(pool, {
    identifier: email,
    password: PASSWORD,
    clientIp,
  });
  if (login.kind !== "ok") throw new Error("login failed");
  const session = await resolveStagingSession(pool, login.token);
  if (!session) throw new Error("session resolution failed");
  return { session, token: login.token };
}

async function saveTrack(
  pool: Pool,
  session: StagingSession,
  type: DiscoveryTrackType,
  input: {
    active: boolean;
    preferences: Record<string, unknown>;
    scoringWeights?: Record<string, number>;
  },
) {
  const parsed = trackWriteSchema.parse({
    ...input,
    activationConfirmed: input.active,
  });
  return upsertStagingTrack(pool, session, {
    type,
    active: parsed.active,
    preferences: parseTrackPreferences(type, parsed.preferences) as Record<
      string,
      unknown
    >,
    scoringWeights:
      Object.keys(parsed.scoringWeights).length > 0
        ? parsed.scoringWeights
        : defaultScoringWeights(),
    activationConfirmed: parsed.activationConfirmed,
  });
}

async function jobCount(pool: Pool, tenant: PostgresTenantContext): Promise<number> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM jobs WHERE workspace_id = $1",
      [tenant.workspaceId],
    );
    return Number(result.rows[0]?.count ?? 0);
  });
}

const CSRF = "slice6-csrf-token";

function trackHttpRequest(type: string, token: string, body: unknown) {
  return new Request(`http://localhost/api/stage/tracks/${type}`, {
    method: "PUT",
    headers: {
      origin: "http://localhost",
      "content-type": "application/json",
      "x-csrf-token": CSRF,
      cookie: `${STAGE_SESSION_COOKIE}=${token}; ${STAGE_CSRF_COOKIE}=${CSRF}`,
    },
    body: JSON.stringify(body),
  });
}

describePg("PostgreSQL Slice 6 independent track settings", () => {
  let isolated: IsolatedPostgres;
  let runtime: RuntimePostgresRole;
  let sessionA: StagingSession;
  let sessionB: StagingSession;
  let tokenA: string;
  let tokenB: string;
  let emailA: string;
  let emailB: string;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    runtime = await createRuntimePostgresRole(isolated);
    emailA = `slice6-a-${randomUUID()}@example.test`;
    emailB = `slice6-b-${randomUUID()}@example.test`;
    const loginA = await createVerifiedLogin(runtime.pool, emailA, "198.51.100.20");
    const loginB = await createVerifiedLogin(runtime.pool, emailB, "198.51.100.21");
    sessionA = loginA.session;
    sessionB = loginB.session;
    tokenA = loginA.token;
    tokenB = loginB.token;
    process.env.POSTGRES_STAGING_ENABLED = "true";
    process.env.POSTGRES_STAGING_DATABASE_URL = runtime.connectionString;
    process.env.POSTGRES_STAGING_TEST_SCHEMA = isolated.schema;
  });

  afterAll(async () => {
    delete process.env.POSTGRES_STAGING_ENABLED;
    delete process.env.POSTGRES_STAGING_DATABASE_URL;
    delete process.env.POSTGRES_STAGING_TEST_SCHEMA;
    await closePostgresStagingPool();
    await runtime.teardown();
    await isolated.teardown();
  });

  it("keeps each customer's settings separate and preserves paused preferences", async () => {
    await saveTrack(runtime.pool, sessionA, "career", {
      active: true,
      preferences: { targetRoles: ["Platform Engineer"], currency: "USD" },
    });
    await saveTrack(runtime.pool, sessionA, "client", {
      active: true,
      preferences: { targetIndustries: ["Energy"], services: ["Audit"] },
    });
    await saveTrack(runtime.pool, sessionA, "project", {
      active: false,
      preferences: { projectTypes: ["Data"], capacity: "Two days" },
    });
    await saveTrack(runtime.pool, sessionB, "career", {
      active: true,
      preferences: { targetRoles: ["Producer"], currency: "EUR" },
    });

    const aTracks = await listStagingTracks(runtime.pool, sessionA);
    const bTracks = await listStagingTracks(runtime.pool, sessionB);
    expect(aTracks.find((track) => track.type === "career")?.preferences).toMatchObject({
      targetRoles: ["Platform Engineer"],
      currency: "USD",
    });
    expect(bTracks.find((track) => track.type === "career")?.preferences).toMatchObject({
      targetRoles: ["Producer"],
      currency: "EUR",
    });
    expect(bTracks.find((track) => track.type === "client")).toBeUndefined();

    const career = aTracks.find((track) => track.type === "career");
    expect(career?.active).toBe(true);
    const paused = await saveTrack(runtime.pool, sessionA, "career", {
      active: false,
      preferences: career?.preferences ?? {},
      scoringWeights: career?.scoringWeights,
    });
    expect(paused?.active).toBe(false);
    expect(paused?.preferences).toMatchObject({ targetRoles: ["Platform Engineer"] });

    const login = await loginWithPassword(runtime.pool, {
      identifier: emailA,
      password: PASSWORD,
      clientIp: "198.51.100.22",
    });
    if (login.kind !== "ok") throw new Error("relogin failed");
    const resumed = await resolveStagingSession(runtime.pool, login.token);
    expect(resumed).not.toBeNull();
    const afterReload = await listStagingTracks(runtime.pool, resumed!);
    expect(afterReload.find((track) => track.type === "career")?.active).toBe(false);
    expect(afterReload.find((track) => track.type === "career")?.preferences).toMatchObject({
      targetRoles: ["Platform Engineer"],
    });

    const bAfter = await listStagingTracks(runtime.pool, sessionB);
    expect(bAfter.find((track) => track.type === "career")?.preferences).toMatchObject({
      targetRoles: ["Producer"],
      currency: "EUR",
    });
  });

  it("rejects forged ownership fields and invalid preferences or weights", () => {
    expect(
      trackWriteSchema.safeParse({
        active: true,
        activationConfirmed: true,
        preferences: {},
        workspaceId: "forged-workspace",
      }).success,
    ).toBe(false);
    expect(
      trackWriteSchema.safeParse({
        active: true,
        activationConfirmed: true,
        preferences: {},
        scoringWeights: { skillFit: 11 },
      }).success,
    ).toBe(false);
    expect(() =>
      parseTrackPreferences("career", { targetRoles: ["Engineer"], unknown: true }),
    ).toThrow();
  });

  it("updates onboarding-visible settings without enqueuing discovery work", async () => {
    await saveTrack(runtime.pool, sessionA, "career", {
      active: true,
      preferences: { targetRoles: ["Reliability Engineer"] },
    });
    expect(await jobCount(runtime.pool, sessionA)).toBe(0);
    const aTracks = await listStagingTracks(runtime.pool, sessionA);
    expect(aTracks.find((track) => track.type === "career")?.preferences).toMatchObject({
      targetRoles: ["Reliability Engineer"],
    });
    expect(await jobCount(runtime.pool, sessionB)).toBe(0);
  });

  it("enforces validated, CSRF-protected HTTP writes and resumes at step 4", async () => {
    const valid = await trackPUT(
      trackHttpRequest("career", tokenA, {
        active: true,
        activationConfirmed: true,
        preferences: { targetRoles: ["Staff Engineer"] },
      }),
      { params: Promise.resolve({ type: "career" }) },
    );
    expect(valid.status).toBe(200);
    await expect(valid.json()).resolves.toMatchObject({
      track: { type: "career", active: true },
    });

    const onboarding = await getStagingOnboardingState(runtime.pool, sessionA);
    expect(onboarding.completedSteps).toContain(3);
    expect(onboarding.currentStep).toBeGreaterThanOrEqual(4);

    const zeroWeights = await trackPUT(
      trackHttpRequest("career", tokenA, {
        active: true,
        activationConfirmed: true,
        preferences: {},
        scoringWeights: { skillFit: 0 },
      }),
      { params: Promise.resolve({ type: "career" }) },
    );
    expect(zeroWeights.status).toBe(422);

    const forged = await trackPUT(
      trackHttpRequest("career", tokenB, {
        active: true,
        activationConfirmed: true,
        preferences: { targetRoles: ["Hijacked"] },
        workspaceId: sessionA.workspaceId,
      }),
      { params: Promise.resolve({ type: "career" }) },
    );
    expect(forged.status).toBe(422);

    const aTracks = await listStagingTracks(runtime.pool, sessionA);
    const bTracks = await listStagingTracks(runtime.pool, sessionB);
    expect(aTracks.find((track) => track.type === "career")?.preferences).toMatchObject({
      targetRoles: ["Staff Engineer"],
    });
    expect(bTracks.find((track) => track.type === "career")?.preferences).toMatchObject({
      targetRoles: ["Producer"],
    });
    expect(await jobCount(runtime.pool, sessionA)).toBe(0);
    expect(await jobCount(runtime.pool, sessionB)).toBe(0);
  });
});
