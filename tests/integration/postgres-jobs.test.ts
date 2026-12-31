import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { requirePostgresStagingWorkerDatabaseUrl } from "@/db/postgres/config";
import { withPostgresTransaction } from "@/db/postgres/pool";
import {
  cancelStagingJob,
  claimNextStagingJob,
  claimStagingJob,
  completeStagingJob,
  enqueueStagingJob,
  failStagingJob,
  getStagingJob,
  listStagingJobs,
  retryStagingJob,
} from "@/modules/jobs/postgres";
import {
  getStagingSchedule,
  SCHEDULED_DISCOVERY_KIND,
  updateStagingSchedule,
} from "@/modules/jobs/postgres-schedules";
import {
  runStagingWorkerTick,
  startStagingWorker,
} from "@/modules/jobs/postgres-worker";
import {
  createIsolatedPostgres,
  createRuntimePostgresRole,
  restrictSlice9RuntimePrivileges,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
  type RuntimePostgresRole,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;

type JobTenant = {
  workspaceId: string;
  userId: string;
};

const STAGING_ENV_KEYS = [
  "POSTGRES_STAGING_ENABLED",
  "POSTGRES_STAGING_WORKER_ENABLED",
  "POSTGRES_STAGING_DISCOVERY_ENABLED",
  "POSTGRES_STAGING_SCHEDULED_DISCOVERY_ENABLED",
  "POSTGRES_STAGING_DATABASE_URL",
  "POSTGRES_STAGING_WORKER_DATABASE_URL",
  "POSTGRES_STAGING_MIGRATION_URL",
  "POSTGRES_STAGING_TEST_SCHEMA",
  "POSTGRES_STAGING_WORKER_POLL_MS",
] as const;

async function createWorkspace(pool: Pool, label: string): Promise<JobTenant> {
  const workspaceId = randomUUID();
  const userId = randomUUID();
  await pool.query(
    "INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3)",
    [userId, `${label}-${userId}@example.test`, "synthetic-test-hash"],
  );
  await pool.query("INSERT INTO workspaces (id, name) VALUES ($1, $2)", [
    workspaceId,
    `Synthetic jobs workspace ${label}`,
  ]);
  await pool.query(
    "INSERT INTO workspace_memberships (workspace_id, user_id, role) VALUES ($1, $2, 'owner')",
    [workspaceId, userId],
  );
  return { workspaceId, userId };
}

async function insertLegacyJob(
  pool: Pool,
  workspaceId: string,
  input: {
    kind?: string;
    payload?: unknown;
    ownerUserId?: string | null;
    maxAttempts?: number;
  } = {},
): Promise<string> {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO jobs
       (id, workspace_id, owner_user_id, kind, payload_json, dedupe_key,
        state, available_at, attempts, max_attempts, created_at, updated_at,
        legacy_record_json)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, 'queued', now(), 0, $7,
             now(), now(), '{}'::jsonb)`,
    [
      id,
      workspaceId,
      input.ownerUserId ?? null,
      input.kind ?? "discovery.manual",
      JSON.stringify(input.payload ?? {}),
      `fixture-${id}`,
      input.maxAttempts ?? 5,
    ],
  );
  return id;
}

describePg("PostgreSQL staging jobs, schedules and worker isolation", () => {
  let isolated: IsolatedPostgres;
  let runtime: RuntimePostgresRole;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    runtime = await createRuntimePostgresRole(isolated);
    await restrictSlice9RuntimePrivileges(isolated, runtime);
  });

  afterEach(() => {
    for (const key of STAGING_ENV_KEYS) delete process.env[key];
  });

  afterAll(async () => {
    for (const key of STAGING_ENV_KEYS) delete process.env[key];
    if (runtime) await runtime.teardown();
    if (isolated) await isolated.teardown();
  });

  it("claims one due job once across concurrent global workers and completes it idempotently", async () => {
    const tenant = await createWorkspace(isolated.pool, "concurrent");
    const { job } = await enqueueStagingJob(runtime.pool, tenant, {
      kind: "discovery.manual",
      payload: {},
      dedupeKey: "concurrent-single-job",
    });

    const claims = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        claimNextStagingJob(runtime.pool, {
          workerId: `worker-${index}`,
          leaseSeconds: 120,
        }),
      ),
    );
    const claimed = claims.filter((claim) => claim !== null);
    expect(claimed).toHaveLength(1);
    expect(claimed[0]?.id).toBe(job.id);
    expect(claimed[0]?.workspaceId).toBe(tenant.workspaceId);
    expect(claimed[0]?.ownerUserId).toBe(tenant.userId);
    expect(claimed[0]?.attempts).toBe(1);

    const first = claimed[0]!;
    const completed = await completeStagingJob(runtime.pool, tenant, {
      jobId: job.id,
      leaseToken: first.leaseToken,
      result: { summary: "only-A" },
    });
    expect(completed).toEqual({ updated: true, state: "completed" });

    const repeated = await completeStagingJob(runtime.pool, tenant, {
      jobId: job.id,
      leaseToken: first.leaseToken,
      result: { summary: "must-not-replace" },
    });
    expect(repeated).toEqual({ updated: false, idempotent: true, state: "completed" });
    const stored = await getStagingJob(runtime.pool, tenant, job.id);
    expect(stored?.result).toEqual({ summary: "only-A" });
    expect(await claimNextStagingJob(runtime.pool, { workerId: "worker-after" })).toBeNull();
  });

  it("recovers an expired lease without duplicate effects or stale completion", async () => {
    const tenant = await createWorkspace(isolated.pool, "recovery");
    const { job } = await enqueueStagingJob(runtime.pool, tenant, {
      kind: "discovery.manual",
      payload: {},
      dedupeKey: "expired-lease",
    });

    const first = await claimNextStagingJob(runtime.pool, {
      workerId: "crashing-worker",
      leaseSeconds: 60,
    });
    expect(first?.id).toBe(job.id);
    expect(first?.attempts).toBe(1);

    await isolated.pool.query(
      "UPDATE jobs SET lease_until = now() - interval '5 seconds' WHERE id = $1",
      [job.id],
    );
    const recovered = await claimNextStagingJob(runtime.pool, {
      workerId: "recovery-worker",
      leaseSeconds: 60,
    });
    expect(recovered?.id).toBe(job.id);
    expect(recovered?.attempts).toBe(2);
    expect(recovered?.leaseToken).not.toBe(first?.leaseToken);

    const stale = await completeStagingJob(runtime.pool, tenant, {
      jobId: job.id,
      leaseToken: first!.leaseToken,
      result: { summary: "stale-crash-effect" },
    });
    expect(stale).toEqual({ updated: false, idempotent: false, state: "running" });

    const fresh = await completeStagingJob(runtime.pool, tenant, {
      jobId: job.id,
      leaseToken: recovered!.leaseToken,
      result: { summary: "recovered-once" },
    });
    expect(fresh).toEqual({ updated: true, state: "completed" });
    expect((await getStagingJob(runtime.pool, tenant, job.id))?.result).toEqual({
      summary: "recovered-once",
    });

    const lease = await isolated.pool.query<{ token: string }>(
      "SELECT token FROM worker_leases WHERE workspace_id = $1 AND job_id = $2",
      [tenant.workspaceId, job.id],
    );
    expect(lease.rows[0]?.token).toBe(recovered?.leaseToken);
  });

  it("isolates A and B job reads, retries, cancellations, results and constraints", async () => {
    const tenantA = await createWorkspace(isolated.pool, "tenant-a");
    const tenantB = await createWorkspace(isolated.pool, "tenant-b");
    const { job: jobA } = await enqueueStagingJob(runtime.pool, tenantA, {
      kind: "discovery.manual",
      payload: {},
      dedupeKey: "tenant-a-job",
    });
    const { job: jobB } = await enqueueStagingJob(runtime.pool, tenantB, {
      kind: "discovery.manual",
      payload: {},
      dedupeKey: "tenant-b-job",
    });

    expect(await getStagingJob(runtime.pool, tenantB, jobA.id)).toBeNull();
    expect((await listStagingJobs(runtime.pool, tenantB)).map((row) => row.id)).toEqual([
      jobB.id,
    ]);
    const crossCancel = await cancelStagingJob(runtime.pool, tenantB, { jobId: jobA.id });
    expect(crossCancel).toEqual({ canceled: false, state: null });

    const claimA = await claimStagingJob(runtime.pool, {
      tenant: tenantA,
      workerId: "worker-a",
    });
    expect(claimA?.id).toBe(jobA.id);
    const crossRetry = await retryStagingJob(runtime.pool, tenantB, {
      jobId: jobA.id,
      leaseToken: claimA!.leaseToken,
      code: "HOSTILE",
      message: "cross-tenant retry",
      delayMs: 0,
    });
    expect(crossRetry).toEqual({ updated: false, idempotent: false, state: null });
    const crossComplete = await completeStagingJob(runtime.pool, tenantB, {
      jobId: jobA.id,
      leaseToken: claimA!.leaseToken,
      result: { summary: "hostile" },
    });
    expect(crossComplete).toEqual({ updated: false, idempotent: false, state: null });

    const doneA = await completeStagingJob(runtime.pool, tenantA, {
      jobId: jobA.id,
      leaseToken: claimA!.leaseToken,
      result: { summary: "worker-a-only" },
    });
    expect(doneA).toEqual({ updated: true, state: "completed" });
    const storedA = await getStagingJob(runtime.pool, tenantA, jobA.id);
    const storedB = await getStagingJob(runtime.pool, tenantB, jobB.id);
    expect(storedA?.result).toEqual({ summary: "worker-a-only" });
    expect(storedB?.result).toBeNull();
    expect(storedB?.state).toBe("queued");

    const crossOwnerInsert = () =>
      isolated.pool.query(
        `INSERT INTO jobs
           (id, workspace_id, owner_user_id, kind, payload_json, dedupe_key,
            state, available_at, attempts, created_at, updated_at, legacy_record_json)
         VALUES ($1, $2, $3, 'discovery.manual', '{}'::jsonb, $4,
                 'queued', now(), 0, now(), now(), '{}'::jsonb)`,
        [randomUUID(), tenantB.workspaceId, tenantA.userId, `cross-${randomUUID()}`],
      );
    await expect(crossOwnerInsert()).rejects.toMatchObject({ code: "23503" });

    await isolated.pool.query(
      "UPDATE jobs SET state = 'canceled', finished_at = now() WHERE id = $1",
      [jobB.id],
    );
  });

  it("rejects missing, revoked and payload-supplied tenant context", async () => {
    const tenant = await createWorkspace(isolated.pool, "context");
    const { job } = await enqueueStagingJob(runtime.pool, tenant, {
      kind: "discovery.manual",
      payload: {},
      dedupeKey: "revoked-owner",
    });
    await isolated.pool.query(
      "UPDATE workspace_memberships SET role = 'member' WHERE workspace_id = $1 AND user_id = $2",
      [tenant.workspaceId, tenant.userId],
    );

    const revoked = await runStagingWorkerTick(runtime.pool, {
      tenant,
      workerId: "context-worker",
    });
    expect(revoked).toMatchObject({
      outcome: "failed",
      jobId: job.id,
      code: "INVALID_TENANT_CONTEXT",
    });
    const stored = await isolated.pool.query<{
      state: string;
      last_error_code: string;
    }>("SELECT state, last_error_code FROM jobs WHERE id = $1", [job.id]);
    expect(stored.rows[0]).toEqual({
      state: "failed",
      last_error_code: "INVALID_TENANT_CONTEXT",
    });

    const legacyId = await insertLegacyJob(isolated.pool, tenant.workspaceId);
    const legacy = await runStagingWorkerTick(runtime.pool, {
      workerId: "legacy-worker",
      now: () => new Date(),
    });
    expect(legacy).toMatchObject({
      outcome: "failed",
      jobId: legacyId,
      code: "INVALID_TENANT_CONTEXT",
    });

    await isolated.pool.query(
      "UPDATE workspace_memberships SET role = 'owner' WHERE workspace_id = $1 AND user_id = $2",
      [tenant.workspaceId, tenant.userId],
    );
    const payloadTenant = await enqueueStagingJob(runtime.pool, tenant, {
      kind: "discovery.manual",
      payload: { workspaceId: randomUUID() },
      dedupeKey: "payload-tenant",
    });
    const rejectedPayload = await runStagingWorkerTick(runtime.pool, {
      tenant,
      workerId: "payload-worker",
    });
    expect(rejectedPayload).toMatchObject({
      outcome: "failed",
      jobId: payloadTenant.job.id,
      code: "TENANT_CONTEXT_IN_PAYLOAD",
    });
  });

  it("handles poison payloads, retries, attempt exhaustion and cancellation", async () => {
    const tenant = await createWorkspace(isolated.pool, "poison");
    const { job: unknownKind } = await enqueueStagingJob(runtime.pool, tenant, {
      kind: "unknown.kind",
      payload: {},
      dedupeKey: "unknown-kind",
    });
    expect(
      await runStagingWorkerTick(runtime.pool, { tenant, workerId: "poison-worker" }),
    ).toMatchObject({
      outcome: "failed",
      jobId: unknownKind.id,
      code: "UNKNOWN_JOB_KIND",
    });

    const { job: extraField } = await enqueueStagingJob(runtime.pool, tenant, {
      kind: "discovery.manual",
      payload: { extra: true },
      dedupeKey: "extra-field",
    });
    expect(
      await runStagingWorkerTick(runtime.pool, { tenant, workerId: "poison-worker" }),
    ).toMatchObject({
      outcome: "failed",
      jobId: extraField.id,
      code: "INVALID_PAYLOAD",
    });

    const arrayPayloadId = await insertLegacyJob(isolated.pool, tenant.workspaceId, {
      ownerUserId: tenant.userId,
      payload: [],
    });
    expect(
      await runStagingWorkerTick(runtime.pool, { tenant, workerId: "poison-worker" }),
    ).toMatchObject({
      outcome: "failed",
      jobId: arrayPayloadId,
      code: "INVALID_PAYLOAD",
    });

    const { job: retryJob } = await enqueueStagingJob(runtime.pool, tenant, {
      kind: "discovery.manual",
      payload: {},
      dedupeKey: "bounded-retry",
      maxAttempts: 2,
    });
    const firstClaim = await claimStagingJob(runtime.pool, {
      tenant,
      workerId: "retry-worker",
    });
    expect(firstClaim?.id).toBe(retryJob.id);
    expect(firstClaim?.attempts).toBe(1);
    const retried = await retryStagingJob(runtime.pool, tenant, {
      jobId: retryJob.id,
      leaseToken: firstClaim!.leaseToken,
      code: "TRANSIENT_PROOF",
      message: "synthetic transient failure",
      delayMs: 0,
    });
    expect(retried).toEqual({ updated: true, state: "queued" });
    const secondClaim = await claimStagingJob(runtime.pool, {
      tenant,
      workerId: "retry-worker",
    });
    expect(secondClaim?.id).toBe(retryJob.id);
    expect(secondClaim?.attempts).toBe(2);
    const exhausted = await retryStagingJob(runtime.pool, tenant, {
      jobId: retryJob.id,
      leaseToken: secondClaim!.leaseToken,
      code: "TRANSIENT_PROOF",
      message: "must not exceed max attempts",
      delayMs: 0,
    });
    expect(exhausted).toEqual({ updated: false, idempotent: false, state: "running" });
    const terminal = await failStagingJob(runtime.pool, tenant, {
      jobId: retryJob.id,
      leaseToken: secondClaim!.leaseToken,
      code: "RETRY_LIMIT",
      message: "The job reached its bounded attempt limit.",
    });
    expect(terminal).toEqual({ updated: true, state: "failed" });

    const { job: cancelJob } = await enqueueStagingJob(runtime.pool, tenant, {
      kind: "discovery.manual",
      payload: {},
      dedupeKey: "cancel-running",
    });
    const canceledClaim = await claimStagingJob(runtime.pool, {
      tenant,
      workerId: "cancel-worker",
    });
    expect(canceledClaim?.id).toBe(cancelJob.id);
    const canceled = await cancelStagingJob(runtime.pool, tenant, { jobId: cancelJob.id });
    expect(canceled).toEqual({ canceled: true, state: "canceled" });
    const staleAfterCancel = await completeStagingJob(runtime.pool, tenant, {
      jobId: cancelJob.id,
      leaseToken: canceledClaim!.leaseToken,
      result: { summary: "must-not-land" },
    });
    expect(staleAfterCancel).toEqual({
      updated: false,
      idempotent: false,
      state: "canceled",
    });
    expect(await claimStagingJob(runtime.pool, { tenant, workerId: "cancel-worker" })).toBeNull();
  });

  it("enforces schedule defaults, consent, ownership and disable cancellation", async () => {
    const tenant = await createWorkspace(isolated.pool, "schedule");
    const initial = await getStagingSchedule(runtime.pool, tenant);
    expect(initial).toMatchObject({
      workspaceId: tenant.workspaceId,
      kind: SCHEDULED_DISCOVERY_KIND,
      enabled: false,
      consent: false,
      revision: 0,
      nextRunAt: null,
    });
    const rows = await isolated.pool.query(
      "SELECT 1 FROM workspace_schedules WHERE workspace_id = $1",
      [tenant.workspaceId],
    );
    expect(rows.rowCount).toBe(0);

    await expect(
      updateStagingSchedule(runtime.pool, tenant, { enabled: true, consent: false }),
    ).rejects.toMatchObject({ code: "CONSENT_REQUIRED" });
    await expect(
      updateStagingSchedule(runtime.pool, tenant, {
        enabled: false,
        consent: false,
        intervalSeconds: 60,
      }),
    ).rejects.toMatchObject({ code: "INVALID_INTERVAL" });

    const now = new Date("2026-05-01T10:00:00.000Z");
    const enabled = await updateStagingSchedule(
      runtime.pool,
      tenant,
      { enabled: true, consent: true, intervalSeconds: 900 },
      now,
    );
    expect(enabled).toMatchObject({
      enabled: true,
      consent: true,
      consentUserId: tenant.userId,
      intervalSeconds: 900,
      revision: 1,
      nextRunAt: "2026-05-01T10:15:00.000Z",
    });
    const queued = await listStagingJobs(runtime.pool, tenant);
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({
      kind: SCHEDULED_DISCOVERY_KIND,
      state: "queued",
      availableAt: "2026-05-01T10:15:00.000Z",
    });

    const disabled = await updateStagingSchedule(
      runtime.pool,
      tenant,
      { enabled: false, consent: false },
      now,
    );
    expect(disabled).toMatchObject({
      enabled: false,
      consent: false,
      consentUserId: null,
      revision: 2,
      nextRunAt: null,
    });
    const canceled = await listStagingJobs(runtime.pool, tenant);
    expect(canceled[0]).toMatchObject({
      state: "canceled",
      lastErrorCode: "SCHEDULE_DISABLED",
    });

    await isolated.pool.query(
      "UPDATE workspace_memberships SET role = 'member' WHERE workspace_id = $1 AND user_id = $2",
      [tenant.workspaceId, tenant.userId],
    );
    await expect(
      updateStagingSchedule(runtime.pool, tenant, { enabled: false, consent: false }),
    ).rejects.toMatchObject({ code: "OWNER_REQUIRED" });
  });

  it("checks discovery flags at execution time and runs schedule scoped work only for its tenant", async () => {
    const tenantA = await createWorkspace(isolated.pool, "flags-a");
    const tenantB = await createWorkspace(isolated.pool, "flags-b");
    await isolated.pool.query(
      "INSERT INTO profiles (id, workspace_id, updated_at) VALUES ($1, $2, now())",
      [randomUUID(), tenantA.workspaceId],
    );
    await isolated.pool.query(
      "INSERT INTO profiles (id, workspace_id, updated_at) VALUES ($1, $2, now())",
      [randomUUID(), tenantB.workspaceId],
    );

    const now = new Date("2026-05-02T10:00:00.000Z");
    const scheduled = await updateStagingSchedule(
      runtime.pool,
      tenantA,
      { enabled: true, consent: true, intervalSeconds: 600 },
      now,
    );
    expect(scheduled.enabled).toBe(true);
    const scheduledJobs = await listStagingJobs(runtime.pool, tenantA);
    const scheduledId = scheduledJobs[0]!.id;
    await isolated.pool.query(
      "UPDATE jobs SET available_at = $2 WHERE id = $1",
      [scheduledId, now.toISOString()],
    );

    expect(
      await runStagingWorkerTick(runtime.pool, {
        tenant: tenantA,
        workerId: "flag-worker",
        now: () => now,
      }),
    ).toMatchObject({
      outcome: "failed",
      jobId: scheduledId,
      code: "FEATURE_DISABLED",
    });

    const { job: scheduledJob2 } = await enqueueStagingJob(runtime.pool, tenantA, {
      kind: SCHEDULED_DISCOVERY_KIND,
      payload: {},
      dedupeKey: "scheduled-second",
      availableAt: now,
    });
    process.env.POSTGRES_STAGING_ENABLED = "true";
    process.env.POSTGRES_STAGING_DISCOVERY_ENABLED = "true";
    expect(
      await runStagingWorkerTick(runtime.pool, {
        tenant: tenantA,
        workerId: "flag-worker",
        now: () => now,
      }),
    ).toMatchObject({
      outcome: "failed",
      jobId: scheduledJob2.id,
      code: "FEATURE_DISABLED",
    });

    const { job: manualJob } = await enqueueStagingJob(runtime.pool, tenantA, {
      kind: "discovery.manual",
      payload: {},
      dedupeKey: "manual-discovery",
      availableAt: now,
    });
    const manualResult = await runStagingWorkerTick(runtime.pool, {
      tenant: tenantA,
      workerId: "flag-worker",
      now: () => now,
    });
    expect(manualResult).toMatchObject({
      outcome: "completed",
      jobId: manualJob.id,
    });
    expect(manualResult.result).toMatchObject({
      status: "completed",
      mode: "manual",
      summary: {
        workspaceId: tenantA.workspaceId,
        profiles: 1,
        opportunities: 0,
        tracks: 0,
      },
    });

    process.env.POSTGRES_STAGING_SCHEDULED_DISCOVERY_ENABLED = "true";
    const { job: scheduledJob3 } = await enqueueStagingJob(runtime.pool, tenantA, {
      kind: SCHEDULED_DISCOVERY_KIND,
      payload: {},
      dedupeKey: "scheduled-third",
      availableAt: now,
    });
    const scheduledResult = await runStagingWorkerTick(runtime.pool, {
      tenant: tenantA,
      workerId: "flag-worker",
      now: () => now,
    });
    expect(scheduledResult).toMatchObject({
      outcome: "completed",
      jobId: scheduledJob3.id,
    });
    expect(scheduledResult.result).toMatchObject({
      status: "completed",
      mode: "scheduled",
      summary: { workspaceId: tenantA.workspaceId, profiles: 1 },
      nextRunAt: "2026-05-02T10:10:00.000Z",
    });
    const scheduleAfter = await getStagingSchedule(runtime.pool, tenantA);
    expect(scheduleAfter.nextRunAt).toBe("2026-05-02T10:10:00.000Z");
    expect(scheduleAfter.lastRunAt).toBe(now.toISOString());
    const allJobsA = await listStagingJobs(runtime.pool, tenantA);
    expect(
      allJobsA.some(
        (job) =>
          job.kind === SCHEDULED_DISCOVERY_KIND &&
          job.state === "queued" &&
          job.availableAt === "2026-05-02T10:10:00.000Z",
      ),
    ).toBe(true);

    const tenantBJobs = await listStagingJobs(runtime.pool, tenantB);
    expect(tenantBJobs).toHaveLength(0);

    const { job: disabledScheduleJob } = await enqueueStagingJob(runtime.pool, tenantB, {
      kind: SCHEDULED_DISCOVERY_KIND,
      payload: {},
      dedupeKey: "disabled-schedule",
      availableAt: now,
    });
    const disabledScheduleResult = await runStagingWorkerTick(runtime.pool, {
      tenant: tenantB,
      workerId: "flag-worker",
      now: () => now,
    });
    expect(disabledScheduleResult).toMatchObject({
      outcome: "failed",
      jobId: disabledScheduleJob.id,
      code: "SCHEDULE_DISABLED",
    });
  });

  it("keeps worker startup behind flags, rejects migration credentials and stops cleanly", async () => {
    const tenant = await createWorkspace(isolated.pool, "worker-smoke");
    expect(() => startStagingWorker({ pool: runtime.pool })).toThrow(
      /not enabled/i,
    );

    process.env.POSTGRES_STAGING_ENABLED = "true";
    process.env.POSTGRES_STAGING_WORKER_ENABLED = "true";
    process.env.POSTGRES_STAGING_DISCOVERY_ENABLED = "true";
    process.env.POSTGRES_STAGING_DATABASE_URL = runtime.connectionString;
    process.env.POSTGRES_STAGING_MIGRATION_URL = runtime.connectionString;
    process.env.POSTGRES_STAGING_WORKER_DATABASE_URL = runtime.connectionString;
    expect(() => requirePostgresStagingWorkerDatabaseUrl()).toThrow(
      /must not use the migration database URL/i,
    );
    process.env.POSTGRES_STAGING_WORKER_DATABASE_URL = TEST_DATABASE_URL;
    expect(requirePostgresStagingWorkerDatabaseUrl()).toBe(TEST_DATABASE_URL);
    delete process.env.POSTGRES_STAGING_WORKER_DATABASE_URL;

    const { job } = await enqueueStagingJob(runtime.pool, tenant, {
      kind: "discovery.manual",
      payload: {},
      dedupeKey: "worker-smoke-job",
    });
    const worker = startStagingWorker({
      pool: runtime.pool,
      workerId: "smoke-worker",
      pollMs: 50,
    });
    try {
      const deadline = Date.now() + 5000;
      let stored = await getStagingJob(runtime.pool, tenant, job.id);
      while (stored?.state !== "completed" && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        stored = await getStagingJob(runtime.pool, tenant, job.id);
      }
      expect(stored?.state).toBe("completed");
      expect(stored?.result).toMatchObject({
        status: "completed",
        mode: "manual",
        summary: { workspaceId: tenant.workspaceId },
      });
    } finally {
      await worker.close();
    }

    const { job: afterStop } = await enqueueStagingJob(runtime.pool, tenant, {
      kind: "discovery.manual",
      payload: {},
      dedupeKey: "after-worker-stop",
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((await getStagingJob(runtime.pool, tenant, afterStop.id))?.state).toBe(
      "queued",
    );
    await cancelStagingJob(runtime.pool, tenant, { jobId: afterStop.id });
  });

  it("denies runtime deletes on durable Slice 9 job evidence", async () => {
    const tenant = await createWorkspace(isolated.pool, "privileges");
    const { job } = await enqueueStagingJob(runtime.pool, tenant, {
      kind: "discovery.manual",
      payload: {},
      dedupeKey: "privilege-job",
    });

    await expect(
      withPostgresTransaction(runtime.pool, tenant, (client) =>
        client.query("DELETE FROM jobs WHERE id = $1", [job.id]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      withPostgresTransaction(runtime.pool, tenant, (client) =>
        client.query("DELETE FROM workspace_schedules WHERE workspace_id = $1", [
          tenant.workspaceId,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      withPostgresTransaction(runtime.pool, tenant, (client) =>
        client.query("DELETE FROM worker_leases WHERE workspace_id = $1", [
          tenant.workspaceId,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await cancelStagingJob(runtime.pool, tenant, { jobId: job.id });
  });
});
