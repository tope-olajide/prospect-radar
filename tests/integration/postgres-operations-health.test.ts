import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { recordWorkerHeartbeat, readPostgresOperationalHealth } from "@/modules/operations/postgres-health";
import { inspectRestoreTarget } from "@/db/postgres/restore-drill";
import { verifyRollbackCompatibility } from "@/db/postgres/rollback-compatibility";
import {
  createIsolatedPostgres,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;

describePg("Slice 11 operations health and recovery checks", () => {
  let isolated: IsolatedPostgres;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
  });

  afterAll(async () => {
    await isolated.teardown();
  });

  it("records aggregate worker heartbeats and evaluates worker health", async () => {
    const missing = await readPostgresOperationalHealth(isolated.pool, {
      workerExpected: true,
    });
    expect(missing.checks.worker).toBe("missing");
    expect(missing.status).toBe("unhealthy");

    await recordWorkerHeartbeat(isolated.pool, "test-worker");
    const healthy = await readPostgresOperationalHealth(isolated.pool, {
      workerExpected: true,
    });
    expect(healthy.checks.worker).toBe("ok");
    expect(healthy.checks.queue).toBe("ok");
    expect(healthy.status).toBe("ok");

    const rows = await isolated.pool.query<{ worker_id: string; queued_jobs: number }>(
      "SELECT worker_id, queued_jobs FROM operations_worker_heartbeats",
    );
    expect(rows.rows).toEqual([{ worker_id: "test-worker", queued_jobs: 0 }]);

    await isolated.pool.query(
      "UPDATE operations_worker_heartbeats SET heartbeat_at = now() - interval '10 minutes'",
    );
    const stale = await readPostgresOperationalHealth(isolated.pool, {
      workerExpected: true,
    });
    expect(stale.checks.worker).toBe("stale");
    expect(stale.status).toBe("unhealthy");

    const disabled = await readPostgresOperationalHealth(isolated.pool, {
      workerExpected: false,
    });
    expect(disabled.checks.worker).toBe("disabled");
    expect(disabled.status).toBe("degraded");
  });

  it("verifies a restored marker workspace and reports recovery lag and loss window", async () => {
    const markerWorkspaceId = randomUUID();
    await isolated.pool.query(
      "INSERT INTO workspaces (id, name) VALUES ($1, $2)",
      [markerWorkspaceId, "Restore drill marker"],
    );
    const now = new Date();
    const recoveryPoint = new Date(now.getTime() + 60_000).toISOString();
    const lastSourceWriteAt = new Date(now.getTime() + 120_000).toISOString();
    const report = await inspectRestoreTarget(isolated.pool, {
      markerWorkspaceId,
      recoveryPoint,
      lastSourceWriteAt,
      now: () => now,
    });
    expect(report.verified).toBe(true);
    expect(report.markerWorkspacePresent).toBe(true);
    expect(report.schemaVersion).toBe("0018");
    expect(report.counts.workspaces).toBe(1);
    expect(report.dataLossWindowSeconds).toBe(60);
    expect(report.recoveryLagSeconds).not.toBeNull();

    const missing = await inspectRestoreTarget(isolated.pool, {
      markerWorkspaceId: randomUUID(),
      recoveryPoint,
    });
    expect(missing.verified).toBe(false);
    expect(missing.issues.join(" ")).toContain("marker workspace");
  });

  it("confirms the preserved schema remains compatible with the previous app version", async () => {
    const report = await verifyRollbackCompatibility(isolated.pool);
    expect(report.compatible).toBe(true);
    expect(report.schemaVersion).toBe("0015");
    expect(report.missingTables).toEqual([]);
    expect(report.missingColumns).toEqual([]);
    expect(report.missingPrivileges).toEqual([]);
  });
});
