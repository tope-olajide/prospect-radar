import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import {
  withPostgresTransaction,
  type PostgresTenantContext,
} from "@/db/postgres/pool";

export const STAGING_JOB_STATES = ["queued", "running", "completed", "failed"] as const;

export interface StagingJobClaim {
  id: string;
  workspaceId: string;
  kind: string;
  payload: unknown;
  dedupeKey: string;
  state: string;
  availableAt: string;
  attempts: number;
  leaseOwner: string;
  leaseToken: string;
  leaseUntil: string;
}

type JobRow = {
  id: string;
  workspace_id: string;
  kind: string;
  payload_json: unknown;
  dedupe_key: string;
  state: string;
  available_at: Date;
  attempts: number;
  lease_owner: string;
  lease_token: string;
  lease_until: Date;
};

export type ClaimStagingJobOptions = {
  tenant: PostgresTenantContext;
  workerId: string;
  leaseSeconds?: number;
};

/**
 * Claim one tenant-owned job. The transaction pins app.workspace_id, the row
 * lock is skipped by concurrent workers, and the lease token is returned so a
 * later completion can be fenced to this claim.
 */
export async function claimStagingJob(
  pool: Pool,
  options: ClaimStagingJobOptions,
): Promise<StagingJobClaim | null> {
  const { tenant, workerId } = options;
  const { workspaceId } = tenant;
  const leaseSeconds = options.leaseSeconds ?? 60;
  if (!workspaceId || !workerId) throw new Error("tenant and workerId are required");
  if (!Number.isInteger(leaseSeconds) || leaseSeconds < 1 || leaseSeconds > 3600) {
    throw new Error("leaseSeconds must be an integer from 1 to 3600");
  }
  const leaseToken = randomUUID();

  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<JobRow>(
      `WITH candidate AS (
         SELECT id
           FROM jobs
          WHERE workspace_id = $1
            AND (
              (state = 'queued' AND available_at <= now())
              OR (state = 'running' AND lease_until IS NOT NULL AND lease_until <= now())
            )
          ORDER BY available_at, id
          FOR UPDATE SKIP LOCKED
          LIMIT 1
       )
       UPDATE jobs j
          SET state = 'running',
              lease_owner = $2,
              lease_token = $3,
              lease_until = now() + make_interval(secs => $4),
              attempts = j.attempts + 1,
              updated_at = now()
         FROM candidate
        WHERE j.id = candidate.id
        RETURNING j.id, j.workspace_id, j.kind, j.payload_json, j.dedupe_key,
                  j.state, j.available_at, j.attempts, j.lease_owner,
                  j.lease_token, j.lease_until`,
      [workspaceId, workerId, leaseToken, leaseSeconds],
    );
    const row = result.rows[0];
    if (!row) return null;

    await client.query(
      `INSERT INTO worker_leases
         (id, workspace_id, job_id, token, expires_at, legacy_record_json)
       VALUES ($1, $2, $3, $4, $5, '{}'::jsonb)
       ON CONFLICT (workspace_id, job_id) DO UPDATE
          SET id = EXCLUDED.id, token = EXCLUDED.token, expires_at = EXCLUDED.expires_at`,
      [randomUUID(), workspaceId, row.id, leaseToken, row.lease_until],
    );

    return {
      id: row.id,
      workspaceId: row.workspace_id,
      kind: row.kind,
      payload: row.payload_json,
      dedupeKey: row.dedupe_key,
      state: row.state,
      availableAt: row.available_at.toISOString(),
      attempts: row.attempts,
      leaseOwner: row.lease_owner,
      leaseToken: row.lease_token,
      leaseUntil: row.lease_until.toISOString(),
    };
  });
}
