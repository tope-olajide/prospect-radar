import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  withPostgresContext,
  withPostgresTransaction,
  type PostgresTenantContext,
} from "@/db/postgres/pool";
import { isWorkspaceSuspended } from "@/modules/admin/workspace-status";

export const STAGING_JOB_STATES = [
  "queued",
  "running",
  "completed",
  "failed",
  "canceled",
] as const;
export type StagingJobState = (typeof STAGING_JOB_STATES)[number];

export interface StagingJobClaim {
  id: string;
  workspaceId: string;
  ownerUserId: string | null;
  kind: string;
  payload: unknown;
  dedupeKey: string;
  state: string;
  availableAt: string;
  attempts: number;
  maxAttempts: number;
  leaseOwner: string;
  leaseToken: string;
  leaseUntil: string;
}

export interface StagingJobRecord {
  id: string;
  workspaceId: string;
  ownerUserId: string | null;
  kind: string;
  payload: unknown;
  dedupeKey: string;
  state: StagingJobState;
  availableAt: string;
  attempts: number;
  maxAttempts: number;
  leaseOwner: string | null;
  leaseUntil: string | null;
  result: unknown;
  lastError: string | null;
  lastErrorCode: string | null;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
  canceledAt: string | null;
}

type JobRow = {
  id: string;
  workspace_id: string;
  owner_user_id: string | null;
  kind: string;
  payload_json: unknown;
  dedupe_key: string;
  state: StagingJobState;
  available_at: Date;
  attempts: number;
  max_attempts: number;
  lease_owner: string | null;
  lease_token: string | null;
  lease_until: Date | null;
  result_json: unknown;
  last_error: string | null;
  last_error_code: string | null;
  created_at: Date;
  updated_at: Date;
  finished_at: Date | null;
  canceled_at: Date | null;
};

type ClaimRow = JobRow & {
  lease_owner: string;
  lease_token: string;
  lease_until: Date;
};

const JOB_COLUMNS = `id, workspace_id, owner_user_id, kind, payload_json,
  dedupe_key, state, available_at, attempts, max_attempts, lease_owner,
  lease_token, lease_until, result_json, last_error, last_error_code,
  created_at, updated_at, finished_at, canceled_at`;

const CLAIM_COLUMNS = `j.id, j.workspace_id, j.owner_user_id, j.kind,
  j.payload_json, j.dedupe_key, j.state, j.available_at, j.attempts,
  j.max_attempts, j.lease_owner, j.lease_token, j.lease_until,
  j.result_json, j.last_error, j.last_error_code, j.created_at,
  j.updated_at, j.finished_at, j.canceled_at`;

function toClaim(row: ClaimRow): StagingJobClaim {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    ownerUserId: row.owner_user_id,
    kind: row.kind,
    payload: row.payload_json,
    dedupeKey: row.dedupe_key,
    state: row.state,
    availableAt: row.available_at.toISOString(),
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    leaseOwner: row.lease_owner,
    leaseToken: row.lease_token,
    leaseUntil: row.lease_until.toISOString(),
  };
}

function toJob(row: JobRow): StagingJobRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    ownerUserId: row.owner_user_id,
    kind: row.kind,
    payload: row.payload_json,
    dedupeKey: row.dedupe_key,
    state: row.state,
    availableAt: row.available_at.toISOString(),
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    leaseOwner: row.lease_owner,
    leaseUntil: row.lease_until?.toISOString() ?? null,
    result: row.result_json,
    lastError: row.last_error,
    lastErrorCode: row.last_error_code,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    finishedAt: row.finished_at?.toISOString() ?? null,
    canceledAt: row.canceled_at?.toISOString() ?? null,
  };
}

export class StagingJobError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "StagingJobError";
  }
}

export type ClaimStagingJobOptions = {
  tenant: PostgresTenantContext;
  workerId: string;
  leaseSeconds?: number;
};

function validateLeaseSeconds(value: number | undefined): number {
  const leaseSeconds = value ?? 60;
  if (
    !Number.isInteger(leaseSeconds) ||
    leaseSeconds < 1 ||
    leaseSeconds > 3600
  ) {
    throw new Error("leaseSeconds must be an integer from 1 to 3600");
  }
  return leaseSeconds;
}

async function insertWorkerLease(
  client: PoolClient,
  row: ClaimRow,
): Promise<void> {
  await client.query(
    `INSERT INTO worker_leases
       (id, workspace_id, job_id, token, expires_at, legacy_record_json)
     VALUES ($1, $2, $3, $4, $5, '{}'::jsonb)
     ON CONFLICT (workspace_id, job_id) DO UPDATE
        SET id = EXCLUDED.id, token = EXCLUDED.token,
            expires_at = EXCLUDED.expires_at`,
    [randomUUID(), row.workspace_id, row.id, row.lease_token, row.lease_until],
  );
}

/**
 * Claim one tenant-owned job. This helper remains workspace-scoped; the
 * background worker uses claimNextStagingJob with a separate worker context.
 */
export async function claimStagingJob(
  pool: Pool,
  options: ClaimStagingJobOptions,
): Promise<StagingJobClaim | null> {
  const { tenant, workerId } = options;
  const { workspaceId, userId } = tenant;
  const leaseSeconds = validateLeaseSeconds(options.leaseSeconds);
  if (!workspaceId || !userId || !workerId) {
    throw new Error("tenant and workerId are required");
  }
  const leaseToken = randomUUID();

  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<ClaimRow>(
      `WITH candidate AS (
         SELECT id
           FROM jobs
          WHERE workspace_id = $1
            AND NOT workspace_is_suspended(workspace_id)
            AND attempts < max_attempts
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
              started_at = COALESCE(j.started_at, now()),
              updated_at = now()
         FROM candidate
        WHERE j.id = candidate.id
        RETURNING ${CLAIM_COLUMNS}`,
      [workspaceId, workerId, leaseToken, leaseSeconds],
    );
    const row = result.rows[0];
    if (!row) return null;
    await insertWorkerLease(client, row);
    return toClaim(row);
  });
}

/**
 * Global claim for a worker transaction. app.worker_id enables only the narrow
 * worker policies; the returned workspace/owner are not trusted until the
 * worker revalidates owner membership under a tenant transaction.
 */
export async function claimNextStagingJob(
  pool: Pool,
  options: { workerId: string; leaseSeconds?: number },
): Promise<StagingJobClaim | null> {
  const workerId = options.workerId?.trim();
  if (!workerId || workerId.length > 200) {
    throw new Error("workerId is required");
  }
  const leaseSeconds = validateLeaseSeconds(options.leaseSeconds);
  const leaseToken = randomUUID();

  return withPostgresContext(pool, { workerId }, async (client) => {
    // An expired claim that has used every attempt is terminal. Preserve its
    // evidence instead of reclaiming it forever.
    await client.query(
      `UPDATE jobs
          SET state = 'failed',
              last_error_code = COALESCE(last_error_code, 'LEASE_EXHAUSTED'),
              last_error = COALESCE(last_error, 'The job lease expired after the final attempt.'),
              lease_owner = NULL,
              lease_token = NULL,
              lease_until = NULL,
              finished_at = now(),
              updated_at = now()
        WHERE state = 'running'
          AND lease_until IS NOT NULL
          AND lease_until <= now()
          AND attempts >= max_attempts`,
    );
    await client.query(
      `UPDATE jobs
          SET state = 'failed',
              last_error_code = COALESCE(last_error_code, 'RETRY_LIMIT'),
              last_error = COALESCE(last_error, 'The job reached its bounded attempt limit.'),
              finished_at = now(),
              updated_at = now()
        WHERE state = 'queued'
          AND attempts >= max_attempts`,
    );

    const result = await client.query<ClaimRow>(
      `WITH candidate AS (
         SELECT id
           FROM jobs
          WHERE NOT workspace_is_suspended(workspace_id)
            AND attempts < max_attempts
            AND (
              (state = 'queued' AND available_at <= now())
              OR (state = 'running' AND lease_until IS NOT NULL AND lease_until <= now())
            )
          ORDER BY available_at, created_at, id
          FOR UPDATE SKIP LOCKED
          LIMIT 1
       )
       UPDATE jobs j
          SET state = 'running',
              lease_owner = $1,
              lease_token = $2,
              lease_until = now() + make_interval(secs => $3),
              attempts = j.attempts + 1,
              started_at = COALESCE(j.started_at, now()),
              updated_at = now()
         FROM candidate
        WHERE j.id = candidate.id
        RETURNING ${CLAIM_COLUMNS}`,
      [workerId, leaseToken, leaseSeconds],
    );
    const row = result.rows[0];
    if (!row) return null;
    await insertWorkerLease(client, row);
    return toClaim(row);
  });
}

export async function enqueueStagingJob(
  pool: Pool,
  tenant: PostgresTenantContext,
  input: {
    kind: string;
    payload: Record<string, unknown>;
    dedupeKey: string;
    availableAt?: Date;
    maxAttempts?: number;
  },
): Promise<{ job: StagingJobRecord; created: boolean }> {
  if (!tenant.workspaceId || !tenant.userId) {
    throw new StagingJobError("TENANT_REQUIRED", "A verified workspace and user are required.");
  }
  if (!input.kind.trim() || input.kind.length > 120) {
    throw new StagingJobError("INVALID_KIND", "Choose a valid job kind.");
  }
  if (!input.dedupeKey.trim() || input.dedupeKey.length > 240) {
    throw new StagingJobError("INVALID_DEDUPE_KEY", "A bounded idempotency key is required.");
  }
  if (
    !input.payload ||
    typeof input.payload !== "object" ||
    Array.isArray(input.payload)
  ) {
    throw new StagingJobError("INVALID_PAYLOAD", "Job payload must be a JSON object.");
  }
  const maxAttempts = input.maxAttempts ?? 5;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 20) {
    throw new StagingJobError("INVALID_ATTEMPTS", "maxAttempts must be from 1 to 20.");
  }

  return withPostgresTransaction(pool, tenant, async (client) => {
    const owner = await client.query(
      `SELECT 1 FROM workspace_memberships
        WHERE workspace_id = $1 AND user_id = $2 AND role = 'owner'`,
      [tenant.workspaceId, tenant.userId],
    );
    if (!owner.rows[0]) {
      throw new StagingJobError(
        "OWNER_REQUIRED",
        "Only the verified workspace owner can enqueue this job.",
      );
    }
    if (await isWorkspaceSuspended(client, tenant.workspaceId)) {
      throw new StagingJobError(
        "WORKSPACE_SUSPENDED",
        "This workspace is suspended and cannot run jobs.",
      );
    }
    const id = randomUUID();
    const inserted = await client.query(
      `INSERT INTO jobs
         (id, workspace_id, owner_user_id, kind, payload_json, dedupe_key,
          state, available_at, attempts, max_attempts, created_at, updated_at,
          legacy_record_json)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, 'queued',
               COALESCE($7::timestamptz, now()), 0, $8, now(), now(),
               '{}'::jsonb)
       ON CONFLICT (workspace_id, dedupe_key) DO NOTHING
       RETURNING ${JOB_COLUMNS}`,
      [
        id,
        tenant.workspaceId,
        tenant.userId,
        input.kind.trim(),
        JSON.stringify(input.payload),
        input.dedupeKey.trim(),
        input.availableAt?.toISOString() ?? null,
        maxAttempts,
      ],
    );
    if (inserted.rows[0]) {
      return { job: toJob(inserted.rows[0] as JobRow), created: true };
    }
    const existing = await client.query<JobRow>(
      `SELECT ${JOB_COLUMNS} FROM jobs
        WHERE workspace_id = $1 AND dedupe_key = $2`,
      [tenant.workspaceId, input.dedupeKey.trim()],
    );
    if (!existing.rows[0]) {
      throw new StagingJobError("ENQUEUE_FAILED", "The job could not be enqueued.");
    }
    return { job: toJob(existing.rows[0]), created: false };
  });
}

export async function listStagingJobs(
  pool: Pool,
  tenant: PostgresTenantContext,
  limit = 50,
): Promise<StagingJobRecord[]> {
  const bounded = Math.max(1, Math.min(200, Math.trunc(limit)));
  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<JobRow>(
      `SELECT ${JOB_COLUMNS} FROM jobs
        WHERE workspace_id = $1
        ORDER BY created_at DESC, id DESC
        LIMIT $2`,
      [tenant.workspaceId, bounded],
    );
    return result.rows.map(toJob);
  });
}

export async function getStagingJob(
  pool: Pool,
  tenant: PostgresTenantContext,
  jobId: string,
): Promise<StagingJobRecord | null> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<JobRow>(
      `SELECT ${JOB_COLUMNS} FROM jobs
        WHERE workspace_id = $1 AND id = $2`,
      [tenant.workspaceId, jobId],
    );
    return result.rows[0] ? toJob(result.rows[0]) : null;
  });
}

export type StagingJobFenceResult =
  | { updated: true; idempotent?: false; state: StagingJobState }
  | { updated: false; idempotent: boolean; state: string | null };

export async function completeStagingJob(
  pool: Pool,
  tenant: PostgresTenantContext,
  input: { jobId: string; leaseToken: string; result?: unknown },
): Promise<StagingJobFenceResult> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const resultJson =
      input.result === undefined ? null : JSON.stringify(input.result);
    const updated = await client.query<{ state: StagingJobState }>(
      `UPDATE jobs
          SET state = 'completed',
              result_json = COALESCE($4::jsonb, result_json),
              lease_owner = NULL,
              lease_token = NULL,
              lease_until = NULL,
              last_error = NULL,
              last_error_code = NULL,
              finished_at = now(),
              updated_at = now()
        WHERE workspace_id = $1 AND id = $2
          AND state = 'running' AND lease_token = $3
        RETURNING state`,
      [tenant.workspaceId, input.jobId, input.leaseToken, resultJson],
    );
    if (updated.rows[0]) {
      return { updated: true, state: updated.rows[0].state };
    }
    const existing = await client.query<{ state: StagingJobState }>(
      `SELECT state FROM jobs WHERE workspace_id = $1 AND id = $2`,
      [tenant.workspaceId, input.jobId],
    );
    const state = existing.rows[0]?.state ?? null;
    return { updated: false, idempotent: state === "completed", state };
  });
}

export async function failStagingJob(
  pool: Pool,
  tenant: PostgresTenantContext,
  input: { jobId: string; leaseToken: string; code: string; message: string },
): Promise<StagingJobFenceResult> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const updated = await client.query<{ state: StagingJobState }>(
      `UPDATE jobs
          SET state = 'failed',
              lease_owner = NULL,
              lease_token = NULL,
              lease_until = NULL,
              last_error_code = $4,
              last_error = $5,
              finished_at = now(),
              updated_at = now()
        WHERE workspace_id = $1 AND id = $2
          AND state = 'running' AND lease_token = $3
        RETURNING state`,
      [
        tenant.workspaceId,
        input.jobId,
        input.leaseToken,
        input.code.slice(0, 120),
        input.message.slice(0, 1000),
      ],
    );
    if (updated.rows[0]) {
      return { updated: true, state: updated.rows[0].state };
    }
    const existing = await client.query<{ state: StagingJobState }>(
      `SELECT state FROM jobs WHERE workspace_id = $1 AND id = $2`,
      [tenant.workspaceId, input.jobId],
    );
    return {
      updated: false,
      idempotent: false,
      state: existing.rows[0]?.state ?? null,
    };
  });
}

export async function retryStagingJob(
  pool: Pool,
  tenant: PostgresTenantContext,
  input: {
    jobId: string;
    leaseToken: string;
    code: string;
    message: string;
    delayMs: number;
  },
): Promise<StagingJobFenceResult> {
  const delayMs = Math.max(0, Math.min(24 * 60 * 60 * 1000, Math.trunc(input.delayMs)));
  return withPostgresTransaction(pool, tenant, async (client) => {
    const updated = await client.query<{ state: StagingJobState }>(
      `UPDATE jobs
          SET state = 'queued',
              available_at = now() + make_interval(secs => $6),
              lease_owner = NULL,
              lease_token = NULL,
              lease_until = NULL,
              last_error_code = $4,
              last_error = $5,
              updated_at = now()
        WHERE workspace_id = $1 AND id = $2
          AND state = 'running' AND lease_token = $3
          AND attempts < max_attempts
        RETURNING state`,
      [
        tenant.workspaceId,
        input.jobId,
        input.leaseToken,
        input.code.slice(0, 120),
        input.message.slice(0, 1000),
        delayMs / 1000,
      ],
    );
    if (updated.rows[0]) {
      return { updated: true, state: updated.rows[0].state };
    }
    const existing = await client.query<{ state: StagingJobState }>(
      `SELECT state FROM jobs WHERE workspace_id = $1 AND id = $2`,
      [tenant.workspaceId, input.jobId],
    );
    return {
      updated: false,
      idempotent: false,
      state: existing.rows[0]?.state ?? null,
    };
  });
}

export async function cancelStagingJob(
  pool: Pool,
  tenant: PostgresTenantContext,
  input: { jobId: string },
): Promise<{ canceled: boolean; state: string | null }> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const updated = await client.query<{ state: StagingJobState }>(
      `UPDATE jobs
          SET state = 'canceled',
              lease_owner = NULL,
              lease_token = NULL,
              lease_until = NULL,
              last_error_code = 'CANCELED',
              last_error = 'Canceled by the workspace owner.',
              canceled_at = now(),
              finished_at = now(),
              updated_at = now()
        WHERE workspace_id = $1 AND id = $2
          AND state IN ('queued', 'running')
        RETURNING state`,
      [tenant.workspaceId, input.jobId],
    );
    if (updated.rows[0]) {
      return { canceled: true, state: updated.rows[0].state };
    }
    const existing = await client.query<{ state: StagingJobState }>(
      `SELECT state FROM jobs WHERE workspace_id = $1 AND id = $2`,
      [tenant.workspaceId, input.jobId],
    );
    return { canceled: false, state: existing.rows[0]?.state ?? null };
  });
}

/**
 * Worker-context terminal update used only when no valid tenant context can be
 * derived from a claim. The lease token still fences the update.
 */
export async function failClaimedJobAsWorker(
  pool: Pool,
  input: {
    workerId: string;
    jobId: string;
    leaseToken: string;
    code: string;
    message: string;
  },
): Promise<boolean> {
  return withPostgresContext(pool, { workerId: input.workerId }, async (client) => {
    const result = await client.query(
      `UPDATE jobs
          SET state = 'failed',
              lease_owner = NULL,
              lease_token = NULL,
              lease_until = NULL,
              last_error_code = $3,
              last_error = $4,
              finished_at = now(),
              updated_at = now()
        WHERE id = $1 AND state = 'running' AND lease_token = $2`,
      [
        input.jobId,
        input.leaseToken,
        input.code.slice(0, 120),
        input.message.slice(0, 1000),
      ],
    );
    return result.rowCount === 1;
  });
}
