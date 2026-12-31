import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { withPostgresTransaction } from "@/db/postgres/pool";
import { enqueueStagingJob, getStagingJob, listStagingJobs } from "@/modules/jobs/postgres";
import {
  getStagingSchedule,
  updateStagingSchedule,
  SCHEDULED_DISCOVERY_KIND,
} from "@/modules/jobs/postgres-schedules";
import { runStagingWorkerTick } from "@/modules/jobs/postgres-worker";
import {
  createIsolatedPostgres,
  createRuntimePostgresRole,
  restrictSlice9RuntimePrivileges,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
  type RuntimePostgresRole,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;

type DiscoveryTenant = { workspaceId: string; userId: string };

const ENV_KEYS = [
  "POSTGRES_STAGING_ENABLED",
  "POSTGRES_STAGING_DISCOVERY_ENABLED",
  "POSTGRES_STAGING_SCHEDULED_DISCOVERY_ENABLED",
  "TAVILY_API_KEY",
  "TAVILY_DAILY_REQUEST_CAP",
  "TAVILY_MONTHLY_REQUEST_CAP",
  "TAVILY_MAX_QUERIES_PER_RUN",
  "TAVILY_MAX_RESULTS_PER_QUERY",
  "PROSPECT_RADAR_SPRITE_CONNECTORS_ENABLED",
] as const;

async function createWorkspaceWithTrack(
  pool: Pool,
  label: string,
): Promise<DiscoveryTenant> {
  const workspaceId = randomUUID();
  const userId = randomUUID();
  await pool.query(
    "INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3)",
    [userId, `${label}-${userId}@example.test`, "synthetic-test-hash"],
  );
  await pool.query("INSERT INTO workspaces (id, name) VALUES ($1, $2)", [
    workspaceId,
    `Synthetic discovery workspace ${label}`,
  ]);
  await pool.query(
    "INSERT INTO workspace_memberships (workspace_id, user_id, role) VALUES ($1, $2, 'owner')",
    [workspaceId, userId],
  );
  const profileId = randomUUID();
  await pool.query(
    "INSERT INTO profiles (id, workspace_id, updated_at) VALUES ($1, $2, now())",
    [profileId, workspaceId],
  );
  await pool.query(
    `INSERT INTO tracks
       (id, workspace_id, profile_id, type, active, preferences_json,
        scoring_weights_json, search_strategy_json, updated_at)
     VALUES ($1, $2, $3, 'career', true, $4::jsonb, '{}'::jsonb, '{}'::jsonb, now())`,
    [
      randomUUID(),
      workspaceId,
      profileId,
      JSON.stringify({
        titles: ["product designer", "brand strategist"],
        locations: ["Lagos"],
        sources: ["tavily"],
      }),
    ],
  );
  return { workspaceId, userId };
}

function jsonResponse(results: Array<Record<string, unknown>>): Response {
  return new Response(JSON.stringify({ results }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describePg("PostgreSQL Tavily discovery", () => {
  let isolated: IsolatedPostgres;
  let runtime: RuntimePostgresRole;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    runtime = await createRuntimePostgresRole(isolated);
    await restrictSlice9RuntimePrivileges(isolated, runtime);
    await isolated.admin.query(
      `REVOKE DELETE ON
         ${isolated.schema}.opportunities,
         ${isolated.schema}.opportunity_tracks,
         ${isolated.schema}.source_observations
       FROM ${runtime.role}`,
    );
    await isolated.admin.query(
      `REVOKE UPDATE ON ${isolated.schema}.source_observations
       FROM ${runtime.role}`,
    );
  });

  afterEach(() => {
    for (const key of ENV_KEYS) delete process.env[key];
  });

  afterAll(async () => {
    for (const key of ENV_KEYS) delete process.env[key];
    if (runtime) await runtime.teardown();
    if (isolated) await isolated.teardown();
  });

  function enableDiscovery(): void {
    process.env.POSTGRES_STAGING_ENABLED = "true";
    process.env.POSTGRES_STAGING_DISCOVERY_ENABLED = "true";
  }

  it("completes without provider calls when TAVILY_API_KEY is absent", async () => {
    const tenant = await createWorkspaceWithTrack(isolated.pool, "no-key");
    enableDiscovery();
    const fetchMock = vi.fn();
    const { job } = await enqueueStagingJob(runtime.pool, tenant, {
      kind: "discovery.manual",
      payload: {},
      dedupeKey: "discovery-no-key",
    });

    const result = await runStagingWorkerTick(runtime.pool, {
      tenant,
      workerId: "discovery-worker",
      discoveryFetcher: fetchMock as unknown as typeof fetch,
    });
    expect(result).toMatchObject({
      outcome: "completed",
      jobId: job.id,
    });
    expect(result.result).toMatchObject({
      status: "completed",
      mode: "manual",
      providerConfigured: false,
      providerCalls: 0,
      queries: 0,
      created: 0,
      budgetExhausted: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();

    const usage = await isolated.pool.query(
      "SELECT 1 FROM usage_ledger WHERE workspace_id = $1",
      [tenant.workspaceId],
    );
    expect(usage.rowCount).toBe(0);
  });

  it("fails closed with BUDGET_NOT_CONFIGURED when caps are missing", async () => {
    const tenant = await createWorkspaceWithTrack(isolated.pool, "no-caps");
    enableDiscovery();
    process.env.TAVILY_API_KEY = "synthetic-tavily-key";
    const fetchMock = vi.fn();
    const { job } = await enqueueStagingJob(runtime.pool, tenant, {
      kind: "discovery.manual",
      payload: {},
      dedupeKey: "discovery-no-caps",
    });

    const result = await runStagingWorkerTick(runtime.pool, {
      tenant,
      workerId: "discovery-worker",
      discoveryFetcher: fetchMock as unknown as typeof fetch,
    });
    expect(result).toMatchObject({
      outcome: "failed",
      jobId: job.id,
      code: "BUDGET_NOT_CONFIGURED",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    const stored = await getStagingJob(runtime.pool, tenant, job.id);
    expect(stored).toMatchObject({
      state: "failed",
      lastErrorCode: "BUDGET_NOT_CONFIGURED",
    });
  });

  it("runs bounded searches, persists opportunities and tracks usage", async () => {
    const tenant = await createWorkspaceWithTrack(isolated.pool, "success");
    enableDiscovery();
    process.env.TAVILY_API_KEY = "synthetic-tavily-key";
    process.env.TAVILY_DAILY_REQUEST_CAP = "5";
    process.env.TAVILY_MONTHLY_REQUEST_CAP = "10";
    process.env.TAVILY_MAX_QUERIES_PER_RUN = "2";
    process.env.TAVILY_MAX_RESULTS_PER_QUERY = "2";

    const requests: Array<{ query: string; maxResults: unknown; auth: string | null }> = [];
    const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        query: string;
        max_results: number;
      };
      const headers = new Headers(init?.headers);
      requests.push({
        query: body.query,
        maxResults: body.max_results,
        auth: headers.get("authorization"),
      });
      if (body.query === "product designer Lagos") {
        return jsonResponse([
          { title: "Role A", url: "https://example.test/roles/a", content: "A" },
          { title: "Role B", url: "https://example.test/roles/b", content: "B" },
          { title: "Ignored", url: "https://example.test/roles/ignored", content: "X" },
        ]);
      }
      return jsonResponse([
        { title: "Role A duplicate", url: "https://example.test/roles/a", content: "A again" },
        { title: "Role C", url: "https://example.test/roles/c", content: "C" },
      ]);
    });

    const { job } = await enqueueStagingJob(runtime.pool, tenant, {
      kind: "discovery.manual",
      payload: {},
      dedupeKey: "discovery-success",
    });

    const result = await runStagingWorkerTick(runtime.pool, {
      tenant,
      workerId: "discovery-worker",
      discoveryFetcher: fetchMock as unknown as typeof fetch,
    });
    expect(result).toMatchObject({
      outcome: "completed",
      jobId: job.id,
    });
    expect(result.result).toMatchObject({
      status: "completed",
      mode: "manual",
      provider: "tavily",
      providerConfigured: true,
      providerCalls: 2,
      queries: 2,
      created: 3,
      updated: 1,
      skipped: 1,
      budgetExhausted: false,
      summary: {
        workspaceId: tenant.workspaceId,
        opportunities: 3,
        profiles: 1,
        tracks: 1,
      },
    });
    expect(requests).toHaveLength(2);
    expect(requests.map((request) => request.query).sort()).toEqual([
      "brand strategist Lagos",
      "product designer Lagos",
    ]);
    expect(requests.every((request) => request.maxResults === 2)).toBe(true);
    expect(requests.every((request) => request.auth === "Bearer synthetic-tavily-key")).toBe(
      true,
    );

    const opportunities = await isolated.pool.query(
      "SELECT url, provider, source FROM opportunities WHERE workspace_id = $1 ORDER BY url",
      [tenant.workspaceId],
    );
    expect(opportunities.rows.map((row) => row.url)).toEqual([
      "https://example.test/roles/a",
      "https://example.test/roles/b",
      "https://example.test/roles/c",
    ]);
    expect(opportunities.rows.every((row) => row.provider === "tavily")).toBe(true);

    const observations = await isolated.pool.query(
      `SELECT source_url, excerpt FROM source_observations
        WHERE workspace_id = $1 ORDER BY source_url`,
      [tenant.workspaceId],
    );
    expect(observations.rows).toEqual([
      { source_url: "https://example.test/roles/a", excerpt: "A" },
      { source_url: "https://example.test/roles/b", excerpt: "B" },
      { source_url: "https://example.test/roles/c", excerpt: "C" },
    ]);

    const tracks = await isolated.pool.query(
      "SELECT 1 FROM opportunity_tracks WHERE workspace_id = $1",
      [tenant.workspaceId],
    );
    expect(tracks.rowCount).toBe(3);

    const usage = await isolated.pool.query<{
      status: string;
      actual_units: number;
      provider: string;
    }>(
      `SELECT status, actual_units, provider FROM usage_ledger
        WHERE workspace_id = $1 ORDER BY created_at`,
      [tenant.workspaceId],
    );
    expect(usage.rows).toEqual([
      { status: "completed", actual_units: 1, provider: "tavily" },
      { status: "completed", actual_units: 1, provider: "tavily" },
    ]);
  });

  it("stops at the daily cap and reports budget exhaustion", async () => {
    const tenant = await createWorkspaceWithTrack(isolated.pool, "capped");
    enableDiscovery();
    process.env.TAVILY_API_KEY = "synthetic-tavily-key";
    process.env.TAVILY_DAILY_REQUEST_CAP = "1";
    process.env.TAVILY_MONTHLY_REQUEST_CAP = "5";
    process.env.TAVILY_MAX_QUERIES_PER_RUN = "2";
    const fetchMock = vi.fn(async () =>
      jsonResponse([
        { title: "Capped role", url: "https://example.test/capped", content: "Capped" },
      ]),
    );

    const { job } = await enqueueStagingJob(runtime.pool, tenant, {
      kind: "discovery.manual",
      payload: {},
      dedupeKey: "discovery-capped",
    });
    const result = await runStagingWorkerTick(runtime.pool, {
      tenant,
      workerId: "discovery-worker",
      discoveryFetcher: fetchMock as unknown as typeof fetch,
    });
    expect(result).toMatchObject({
      outcome: "completed",
      jobId: job.id,
    });
    expect(result.result).toMatchObject({
      providerConfigured: true,
      providerCalls: 1,
      queries: 2,
      created: 1,
      budgetExhausted: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const usage = await isolated.pool.query(
      "SELECT 1 FROM usage_ledger WHERE workspace_id = $1",
      [tenant.workspaceId],
    );
    expect(usage.rowCount).toBe(1);
  });

  it("completes scheduled discovery under exhaustion and enqueues the next run", async () => {
    const tenant = await createWorkspaceWithTrack(isolated.pool, "scheduled");
    enableDiscovery();
    process.env.POSTGRES_STAGING_SCHEDULED_DISCOVERY_ENABLED = "true";
    process.env.TAVILY_API_KEY = "synthetic-tavily-key";
    process.env.TAVILY_DAILY_REQUEST_CAP = "1";
    process.env.TAVILY_MONTHLY_REQUEST_CAP = "5";
    process.env.TAVILY_MAX_QUERIES_PER_RUN = "2";

    const scheduledFor = new Date("2026-06-01T10:00:00.000Z");
    const now = new Date("2026-06-01T10:10:00.000Z");
    await updateStagingSchedule(
      runtime.pool,
      tenant,
      { enabled: true, consent: true, intervalSeconds: 600 },
      scheduledFor,
    );
    const queued = await listStagingJobs(runtime.pool, tenant);
    const scheduledJob = queued.find((job) => job.kind === SCHEDULED_DISCOVERY_KIND);
    expect(scheduledJob).toBeTruthy();
    expect(scheduledJob!.availableAt).toBe(now.toISOString());

    const fetchMock = vi.fn(async () =>
      jsonResponse([
        { title: "Scheduled role", url: "https://example.test/scheduled", content: "S" },
      ]),
    );
    const result = await runStagingWorkerTick(runtime.pool, {
      tenant,
      workerId: "discovery-worker",
      now: () => now,
      discoveryFetcher: fetchMock as unknown as typeof fetch,
    });
    expect(result).toMatchObject({
      outcome: "completed",
      jobId: scheduledJob!.id,
    });
    expect(result.result).toMatchObject({
      status: "completed",
      mode: "scheduled",
      provider: "tavily",
      providerCalls: 1,
      budgetExhausted: true,
      nextRunAt: "2026-06-01T10:20:00.000Z",
    });
    const schedule = await getStagingSchedule(runtime.pool, tenant);
    expect(schedule.nextRunAt).toBe("2026-06-01T10:20:00.000Z");
    expect(schedule.lastRunAt).toBe(now.toISOString());

    const jobsAfter = await listStagingJobs(runtime.pool, tenant);
    expect(
      jobsAfter.some(
        (job) =>
          job.kind === SCHEDULED_DISCOVERY_KIND &&
          job.state === "queued" &&
          job.availableAt === "2026-06-01T10:20:00.000Z",
      ),
    ).toBe(true);
  });

  it("uses the Sprite Tavily connector gateway without a provider key on the Sprite", async () => {
    const tenant = await createWorkspaceWithTrack(isolated.pool, "connector");
    enableDiscovery();
    process.env.PROSPECT_RADAR_SPRITE_CONNECTORS_ENABLED = "true";
    process.env.TAVILY_DAILY_REQUEST_CAP = "5";
    process.env.TAVILY_MONTHLY_REQUEST_CAP = "10";
    process.env.TAVILY_MAX_QUERIES_PER_RUN = "1";
    process.env.TAVILY_MAX_RESULTS_PER_QUERY = "2";

    const requests: Array<{
      url: string;
      auth: string | null;
      clientName: string | null;
      clientSource: string | null;
    }> = [];
    const fetchMock = vi.fn(async (url: unknown, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      requests.push({
        url: String(url),
        auth: headers.get("authorization"),
        clientName: headers.get("x-client-name"),
        clientSource: headers.get("x-client-source"),
      });
      return jsonResponse([
        { title: "Connector role", url: "https://example.test/connector-role", content: "C" },
      ]);
    });
    const connectorDiscoverer = vi.fn(async () => ({
      name: "tavily",
      state: "connected" as const,
      baseUrl: "http://sprite.internal/v1/gateway/tavily/test-connector",
      allowedOperations: ["search", "extract", "usage"],
    }));

    const { job } = await enqueueStagingJob(runtime.pool, tenant, {
      kind: "discovery.manual",
      payload: {},
      dedupeKey: "discovery-connector",
    });
    const result = await runStagingWorkerTick(runtime.pool, {
      tenant,
      workerId: "discovery-worker",
      discoveryFetcher: fetchMock as unknown as typeof fetch,
      connectorDiscoverer,
    });
    expect(result).toMatchObject({
      outcome: "completed",
      jobId: job.id,
    });
    expect(result.result).toMatchObject({
      providerConfigured: true,
      providerCalls: 1,
      created: 1,
      budgetExhausted: false,
    });
    expect(connectorDiscoverer).toHaveBeenCalledWith("tavily");
    expect(requests).toHaveLength(1);
    expect(requests[0]).toEqual({
      url: "http://sprite.internal/v1/gateway/tavily/test-connector/search",
      auth: null,
      clientName: "flyio-sprites",
      clientSource: "flyio-sprites",
    });
  });

  it("denies runtime deletes on discovery records and observation updates", async () => {
    const tenant = await createWorkspaceWithTrack(isolated.pool, "privileges");

    await expect(
      withPostgresTransaction(runtime.pool, tenant, (client) =>
        client.query("DELETE FROM opportunities WHERE workspace_id = $1", [
          tenant.workspaceId,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      withPostgresTransaction(runtime.pool, tenant, (client) =>
        client.query("DELETE FROM opportunity_tracks WHERE workspace_id = $1", [
          tenant.workspaceId,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      withPostgresTransaction(runtime.pool, tenant, (client) =>
        client.query(
          "UPDATE source_observations SET excerpt = 'tampered' WHERE workspace_id = $1",
          [tenant.workspaceId],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      withPostgresTransaction(runtime.pool, tenant, (client) =>
        client.query("DELETE FROM source_observations WHERE workspace_id = $1", [
          tenant.workspaceId,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
});
