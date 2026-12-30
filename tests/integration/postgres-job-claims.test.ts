import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { claimStagingJob } from "@/modules/jobs/postgres";
import {
  createIsolatedPostgres,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;

async function createWorkspace(pool: Pool): Promise<string> {
  const id = randomUUID();
  await pool.query("INSERT INTO workspaces (id, name) VALUES ($1, $2)", [
    id,
    "Synthetic job-claim workspace",
  ]);
  return id;
}

async function queueJob(
  pool: Pool,
  workspaceId: string,
  options: {
    id?: string;
    availableAt?: string;
    dedupeKey?: string;
  } = {},
): Promise<string> {
  const id = options.id ?? randomUUID();
  await pool.query(
    `INSERT INTO jobs
       (id, workspace_id, kind, payload_json, dedupe_key, state, available_at,
        attempts, created_at, updated_at, legacy_record_json)
     VALUES ($1, $2, 'discovery', '{"fixture":true}'::jsonb, $3, 'queued',
             COALESCE($4::timestamptz, now()), 0, now(), now(), '{}'::jsonb)`,
    [id, workspaceId, options.dedupeKey ?? `dedupe-${id}`, options.availableAt ?? null],
  );
  return id;
}

describePg("PostgreSQL staging job claims", () => {
  let isolated: IsolatedPostgres;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
  });

  afterAll(async () => {
    await isolated.teardown();
  });

  it("claims the oldest due job and returns its workspace, lease token and attempt", async () => {
    const workspaceId = await createWorkspace(isolated.pool);
    await queueJob(isolated.pool, workspaceId, {
      availableAt: "2026-02-02T10:00:00.000Z",
      dedupeKey: "older",
    });
    const newerId = await queueJob(isolated.pool, workspaceId, {
      availableAt: "2026-02-02T11:00:00.000Z",
      dedupeKey: "newer",
    });
    await queueJob(isolated.pool, workspaceId, {
      availableAt: "2030-01-01T00:00:00.000Z",
      dedupeKey: "future",
    });

    const first = await claimStagingJob(isolated.pool, {
      workspaceId,
      workerId: "worker-a",
      leaseSeconds: 120,
    });
    expect(first).not.toBeNull();
    expect(first?.workspaceId).toBe(workspaceId);
    expect(first?.state).toBe("running");
    expect(first?.attempts).toBe(1);
    expect(first?.leaseOwner).toBe("worker-a");
    expect(first?.leaseToken).toMatch(/^[0-9a-f-]{36}$/);
    expect(new Date(first?.leaseUntil ?? 0).getTime()).toBeGreaterThan(Date.now());
    expect(first?.dedupeKey).toBe("older");

    const second = await claimStagingJob(isolated.pool, {
      workspaceId,
      workerId: "worker-b",
    });
    expect(second?.id).toBe(newerId);
    expect(second?.leaseToken).not.toBe(first?.leaseToken);
  });

  it("never claims a job owned by another workspace", async () => {
    const workspaceA = await createWorkspace(isolated.pool);
    const workspaceB = await createWorkspace(isolated.pool);
    const jobB = await queueJob(isolated.pool, workspaceB);

    expect(
      await claimStagingJob(isolated.pool, {
        workspaceId: workspaceA,
        workerId: "worker-a",
      }),
    ).toBeNull();

    const claim = await claimStagingJob(isolated.pool, {
      workspaceId: workspaceB,
      workerId: "worker-b",
    });
    expect(claim?.id).toBe(jobB);
    expect(claim?.workspaceId).toBe(workspaceB);
  });

  it("gives concurrent workers distinct jobs through SKIP LOCKED", async () => {
    const workspaceId = await createWorkspace(isolated.pool);
    const jobIds = [];
    for (let index = 0; index < 8; index += 1) {
      jobIds.push(await queueJob(isolated.pool, workspaceId));
    }

    const claims = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        claimStagingJob(isolated.pool, {
          workspaceId,
          workerId: `worker-${index}`,
          leaseSeconds: 120,
        }),
      ),
    );
    const claimed = claims.filter((claim) => claim !== null);
    expect(claimed).toHaveLength(8);
    expect(new Set(claimed.map((claim) => claim?.id)).size).toBe(8);
    expect(new Set(claimed.map((claim) => claim?.id))).toEqual(new Set(jobIds));
  });

  it("reclaims an expired running lease and increments attempts", async () => {
    const workspaceId = await createWorkspace(isolated.pool);
    const jobId = await queueJob(isolated.pool, workspaceId);
    const first = await claimStagingJob(isolated.pool, {
      workspaceId,
      workerId: "worker-a",
      leaseSeconds: 60,
    });
    expect(first?.id).toBe(jobId);

    await isolated.pool.query(
      `UPDATE jobs SET lease_until = now() - interval '1 second' WHERE id = $1`,
      [jobId],
    );
    const reclaimed = await claimStagingJob(isolated.pool, {
      workspaceId,
      workerId: "worker-b",
      leaseSeconds: 60,
    });
    expect(reclaimed?.id).toBe(jobId);
    expect(reclaimed?.attempts).toBe(2);
    expect(reclaimed?.leaseOwner).toBe("worker-b");
    expect(reclaimed?.leaseToken).not.toBe(first?.leaseToken);

    const lease = await isolated.pool.query<{ token: string; expires_at: Date }>(
      `SELECT token, expires_at FROM worker_leases WHERE job_id = $1`,
      [jobId],
    );
    expect(lease.rows[0]?.token).toBe(reclaimed?.leaseToken);
    expect(lease.rows[0]?.expires_at.toISOString()).toBe(reclaimed?.leaseUntil);
  });
});
