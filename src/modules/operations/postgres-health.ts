import type { Pool } from "pg";
import { withPostgresContext } from "@/db/postgres/pool";
import { logEvent } from "@/lib/structured-log";
import {
  evaluateOperationalHealth,
  operationalHealthThresholds,
  type OperationalHealth,
} from "./health";

type HeartbeatRow = {
  heartbeatAgeSeconds: number | null;
  oldestQueuedAgeSeconds: number | null;
};

/**
 * Record one aggregate worker heartbeat. Runs inside a worker context so the
 * jobs RLS policy exposes global queue counts without exposing row content.
 */
export async function recordWorkerHeartbeat(pool: Pool, workerId: string): Promise<void> {
  const normalized = workerId.trim();
  if (!normalized || normalized.length > 200) {
    throw new Error("workerId is required and must be at most 200 characters");
  }
  await withPostgresContext(pool, { workerId: normalized }, async (client) => {
    await client.query(
      `WITH stats AS (
         SELECT count(*) FILTER (WHERE state = 'queued')::int AS queued_jobs,
                count(*) FILTER (WHERE state = 'running')::int AS running_jobs,
                min(created_at) FILTER (WHERE state = 'queued') AS oldest_queued_at
           FROM jobs
       )
       INSERT INTO operations_worker_heartbeats
         (worker_id, heartbeat_at, queued_jobs, running_jobs, oldest_queued_at)
       SELECT $1, now(), queued_jobs, running_jobs, oldest_queued_at FROM stats
       ON CONFLICT (worker_id) DO UPDATE SET
         heartbeat_at = EXCLUDED.heartbeat_at,
         queued_jobs = EXCLUDED.queued_jobs,
         running_jobs = EXCLUDED.running_jobs,
         oldest_queued_at = EXCLUDED.oldest_queued_at`,
      [normalized],
    );
  });
}

export async function readPostgresOperationalHealth(
  pool: Pool,
  options: {
    workerExpected: boolean;
    env?: Record<string, string | undefined>;
    now?: () => Date;
  },
): Promise<OperationalHealth> {
  const env = options.env ?? process.env;
  const now = options.now ?? (() => new Date());
  try {
    await pool.query("SELECT 1");
    const result = await pool.query<HeartbeatRow>(
      `SELECT
         GREATEST(0, EXTRACT(EPOCH FROM (now() - heartbeat_at)))::float8 AS "heartbeatAgeSeconds",
         CASE
           WHEN queued_jobs > 0 AND oldest_queued_at IS NOT NULL
             THEN GREATEST(0, EXTRACT(EPOCH FROM (now() - oldest_queued_at)))::float8
           ELSE NULL
         END AS "oldestQueuedAgeSeconds"
         FROM operations_worker_heartbeats
        ORDER BY heartbeat_at DESC
        LIMIT 1`,
    );
    const latest = result.rows[0];
    return evaluateOperationalHealth({
      runtime: "postgres",
      now: now(),
      databaseReachable: true,
      workerExpected: options.workerExpected,
      heartbeatAgeSeconds: latest?.heartbeatAgeSeconds ?? null,
      oldestQueuedAgeSeconds: latest?.oldestQueuedAgeSeconds ?? null,
      thresholds: operationalHealthThresholds(env),
    });
  } catch {
    logEvent("operations_health_database_unavailable");
    return evaluateOperationalHealth({
      runtime: "postgres",
      now: now(),
      databaseReachable: false,
      workerExpected: options.workerExpected,
      heartbeatAgeSeconds: null,
      oldestQueuedAgeSeconds: null,
      thresholds: operationalHealthThresholds(env),
    });
  }
}
