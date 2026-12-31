import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  withPostgresTransaction,
  type PostgresTenantContext,
} from "@/db/postgres/pool";
import { isWorkspaceSuspended } from "@/modules/admin/workspace-status";

export const SCHEDULED_DISCOVERY_KIND = "discovery.scheduled" as const;
const MIN_INTERVAL_SECONDS = 300;
const MAX_INTERVAL_SECONDS = 604800;
const DEFAULT_INTERVAL_SECONDS = 3600;

export class StagingScheduleError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "StagingScheduleError";
  }
}

export type StagingScheduleRecord = {
  workspaceId: string;
  kind: typeof SCHEDULED_DISCOVERY_KIND;
  enabled: boolean;
  consent: boolean;
  consentUserId: string | null;
  consentAt: string | null;
  intervalSeconds: number;
  nextRunAt: string | null;
  lastRunAt: string | null;
  revision: number;
  updatedAt: string | null;
};

type ScheduleRow = {
  workspace_id: string;
  kind: typeof SCHEDULED_DISCOVERY_KIND;
  enabled: boolean;
  consent: boolean;
  consent_user_id: string | null;
  consent_at: Date | null;
  interval_seconds: number;
  next_run_at: Date | null;
  last_run_at: Date | null;
  revision: number;
  updated_at: Date;
};

function toSchedule(row: ScheduleRow): StagingScheduleRecord {
  return {
    workspaceId: row.workspace_id,
    kind: row.kind,
    enabled: row.enabled,
    consent: row.consent,
    consentUserId: row.consent_user_id,
    consentAt: row.consent_at?.toISOString() ?? null,
    intervalSeconds: row.interval_seconds,
    nextRunAt: row.next_run_at?.toISOString() ?? null,
    lastRunAt: row.last_run_at?.toISOString() ?? null,
    revision: row.revision,
    updatedAt: row.updated_at.toISOString(),
  };
}

function defaultSchedule(workspaceId: string): StagingScheduleRecord {
  return {
    workspaceId,
    kind: SCHEDULED_DISCOVERY_KIND,
    enabled: false,
    consent: false,
    consentUserId: null,
    consentAt: null,
    intervalSeconds: DEFAULT_INTERVAL_SECONDS,
    nextRunAt: null,
    lastRunAt: null,
    revision: 0,
    updatedAt: null,
  };
}

async function assertOwner(
  client: PoolClient,
  tenant: PostgresTenantContext,
): Promise<void> {
  const owner = await client.query(
    `SELECT 1 FROM workspace_memberships
      WHERE workspace_id = $1 AND user_id = $2 AND role = 'owner'`,
    [tenant.workspaceId, tenant.userId],
  );
  if (!owner.rows[0]) {
    throw new StagingScheduleError(
      "OWNER_REQUIRED",
      "Only the verified workspace owner can change schedules.",
    );
  }
}

async function insertScheduledDiscoveryJob(
  client: PoolClient,
  input: {
    workspaceId: string;
    ownerUserId: string;
    runAt: Date;
    revision: number;
  },
): Promise<void> {
  const runAtIso = input.runAt.toISOString();
  await client.query(
    `INSERT INTO jobs
       (id, workspace_id, owner_user_id, kind, payload_json, dedupe_key,
        state, available_at, attempts, max_attempts, created_at, updated_at,
        legacy_record_json)
     VALUES ($1, $2, $3, $4, '{}'::jsonb, $5, 'queued',
             $6::timestamptz, 0, 5, now(), now(), '{}'::jsonb)
     ON CONFLICT (workspace_id, dedupe_key) DO UPDATE
       SET owner_user_id = EXCLUDED.owner_user_id,
           payload_json = EXCLUDED.payload_json,
           state = 'queued',
           available_at = EXCLUDED.available_at,
           attempts = 0,
           max_attempts = EXCLUDED.max_attempts,
           lease_owner = NULL,
           lease_token = NULL,
           lease_until = NULL,
           result_json = NULL,
           last_error = NULL,
           last_error_code = NULL,
           started_at = NULL,
           finished_at = NULL,
           canceled_at = NULL,
           updated_at = now()
     WHERE jobs.state IN ('failed', 'canceled')`,
    [
      randomUUID(),
      input.workspaceId,
      input.ownerUserId,
      SCHEDULED_DISCOVERY_KIND,
      `${SCHEDULED_DISCOVERY_KIND}:${input.workspaceId}:${runAtIso}:r${input.revision}`,
      runAtIso,
    ],
  );
}

export async function getStagingSchedule(
  pool: Pool,
  tenant: PostgresTenantContext,
  kind: typeof SCHEDULED_DISCOVERY_KIND = SCHEDULED_DISCOVERY_KIND,
): Promise<StagingScheduleRecord> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<ScheduleRow>(
      `SELECT * FROM workspace_schedules
        WHERE workspace_id = $1 AND kind = $2`,
      [tenant.workspaceId, kind],
    );
    return result.rows[0]
      ? toSchedule(result.rows[0])
      : defaultSchedule(tenant.workspaceId);
  });
}

export async function updateStagingSchedule(
  pool: Pool,
  tenant: PostgresTenantContext,
  input: {
    enabled: unknown;
    consent: unknown;
    intervalSeconds?: unknown;
  },
  now = new Date(),
): Promise<StagingScheduleRecord> {
  if (typeof input.enabled !== "boolean") {
    throw new StagingScheduleError("INVALID_ENABLED", "Choose whether the schedule is enabled.");
  }
  if (typeof input.consent !== "boolean") {
    throw new StagingScheduleError("INVALID_CONSENT", "Choose whether consent is granted.");
  }
  const intervalSeconds =
    input.intervalSeconds === undefined
      ? undefined
      : typeof input.intervalSeconds === "number" &&
          Number.isInteger(input.intervalSeconds) &&
          input.intervalSeconds >= MIN_INTERVAL_SECONDS &&
          input.intervalSeconds <= MAX_INTERVAL_SECONDS
        ? input.intervalSeconds
        : null;
  if (intervalSeconds === null) {
    throw new StagingScheduleError(
      "INVALID_INTERVAL",
      "Choose an interval from 5 minutes to 7 days.",
    );
  }
  if (input.enabled && !input.consent) {
    throw new StagingScheduleError(
      "CONSENT_REQUIRED",
      "Scheduled discovery requires explicit workspace consent.",
    );
  }

  return withPostgresTransaction(pool, tenant, async (client) => {
    await assertOwner(client, tenant);
    if (await isWorkspaceSuspended(client, tenant.workspaceId)) {
      throw new StagingScheduleError(
        "WORKSPACE_SUSPENDED",
        "This workspace is suspended and cannot change schedules.",
      );
    }
    const existingResult = await client.query<ScheduleRow>(
      `SELECT * FROM workspace_schedules
        WHERE workspace_id = $1 AND kind = $2 FOR UPDATE`,
      [tenant.workspaceId, SCHEDULED_DISCOVERY_KIND],
    );
    const existing = existingResult.rows[0] ?? null;
    const nextInterval = intervalSeconds ?? existing?.interval_seconds ?? DEFAULT_INTERVAL_SECONDS;
    const consent = input.consent;
    const consentTurnsOn = consent && (!existing || !existing.consent);
    const consentUserId = consent
      ? existing?.consent_user_id ?? tenant.userId
      : null;
    const consentAt = consent
      ? consentTurnsOn || !existing?.consent_at
        ? now.toISOString()
        : existing.consent_at.toISOString()
      : null;
    const enabling = input.enabled && !(existing?.enabled ?? false);
    const intervalChanged = Boolean(existing) && nextInterval !== existing?.interval_seconds;
    const nextRunAt = input.enabled
      ? enabling || intervalChanged || !existing?.next_run_at
        ? new Date(now.getTime() + nextInterval * 1000)
        : existing.next_run_at
      : null;
    const revision = (existing?.revision ?? 0) + 1;
    const saved = await client.query<ScheduleRow>(
      `INSERT INTO workspace_schedules
         (workspace_id, kind, enabled, consent, consent_user_id, consent_at,
          interval_seconds, next_run_at, last_run_at, revision, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL, $9, $10, $10)
       ON CONFLICT (workspace_id, kind) DO UPDATE
          SET enabled = EXCLUDED.enabled,
              consent = EXCLUDED.consent,
              consent_user_id = EXCLUDED.consent_user_id,
              consent_at = EXCLUDED.consent_at,
              interval_seconds = EXCLUDED.interval_seconds,
              next_run_at = EXCLUDED.next_run_at,
              revision = EXCLUDED.revision,
              updated_at = EXCLUDED.updated_at
       RETURNING *`,
      [
        tenant.workspaceId,
        SCHEDULED_DISCOVERY_KIND,
        input.enabled,
        consent,
        consentUserId,
        consentAt,
        nextInterval,
        nextRunAt?.toISOString() ?? null,
        revision,
        now.toISOString(),
      ],
    );
    if (input.enabled && nextRunAt) {
      const unchanged =
        existing?.enabled === true && existing.next_run_at?.getTime() === nextRunAt.getTime();
      if (!unchanged) {
        await insertScheduledDiscoveryJob(client, {
          workspaceId: tenant.workspaceId,
          ownerUserId: tenant.userId,
          runAt: nextRunAt,
          revision,
        });
      }
    } else if (!input.enabled) {
      await client.query(
        `UPDATE jobs
            SET state = 'canceled',
                last_error_code = 'SCHEDULE_DISABLED',
                last_error = 'The workspace schedule was disabled.',
                canceled_at = $2,
                finished_at = $2,
                updated_at = $2
          WHERE workspace_id = $1 AND kind = $3 AND state = 'queued'`,
        [tenant.workspaceId, now.toISOString(), SCHEDULED_DISCOVERY_KIND],
      );
    }
    return toSchedule(saved.rows[0]);
  });
}
