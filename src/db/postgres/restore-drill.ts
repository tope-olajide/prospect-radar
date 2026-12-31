import type { Pool } from "pg";

export const RESTORE_DRILL_TABLES = [
  "users",
  "workspaces",
  "profiles",
  "profile_facts",
  "evidence_items",
  "opportunities",
  "jobs",
  "notification_outbox",
] as const;

export type RestoreDrillReport = {
  verified: boolean;
  schemaVersion: string | null;
  counts: Record<string, number>;
  latestRestoredWriteAt: string | null;
  recoveryPoint: string;
  markerWorkspacePresent: boolean;
  markerCreatedAt: string | null;
  recoveryLagSeconds: number | null;
  lastSourceWriteAt: string | null;
  dataLossWindowSeconds: number | null;
  rlsBypassAvailable: boolean;
  issues: string[];
  checkedAt: string;
};

function iso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function parseDate(value: string | undefined, label: string): Date | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(label + " is not a valid ISO timestamp");
  }
  return date;
}

/**
 * Verify a restored branch after a PITR drill. The target connection must be a
 * dedicated restored branch with a role that can bypass RLS for aggregate
 * verification (never the application runtime role). No row content is read.
 */
export async function inspectRestoreTarget(
  pool: Pool,
  options: {
    markerWorkspaceId: string;
    recoveryPoint: string;
    lastSourceWriteAt?: string;
    now?: () => Date;
  },
): Promise<RestoreDrillReport> {
  const recoveryPoint = parseDate(options.recoveryPoint, "recoveryPoint");
  if (!recoveryPoint) throw new Error("recoveryPoint is required");
  const lastSource = parseDate(options.lastSourceWriteAt, "lastSourceWriteAt");
  const markerWorkspaceId = options.markerWorkspaceId.trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(markerWorkspaceId)) {
    throw new Error("markerWorkspaceId must be a UUID");
  }
  const issues: string[] = [];

  const role = await pool.query<{ bypass: boolean }>(
    `SELECT (rolsuper OR rolbypassrls) AS bypass
       FROM pg_roles WHERE rolname = current_user`,
  );
  const rlsBypassAvailable = role.rows[0]?.bypass === true;

  const versions = await pool.query<{ version: string }>(
    "SELECT version FROM postgres_migrations ORDER BY version DESC LIMIT 1",
  );
  const schemaVersion = versions.rows[0]?.version ?? null;
  if (!schemaVersion) issues.push("migration ledger is missing or empty");

  const counts: Record<string, number> = {};
  for (const table of RESTORE_DRILL_TABLES) {
    const result = await pool.query<{ count: string }>(
      `SELECT count(*) AS count FROM ${table}`,
    );
    counts[table] = Number(result.rows[0]?.count ?? 0);
  }
  if (!rlsBypassAvailable) {
    issues.push(
      "restore verification role cannot bypass RLS; aggregate counts may be incomplete",
    );
  }

  const latest = await pool.query<{ at: Date | null }>(
    `SELECT max(at) AS at FROM (
       SELECT max(updated_at) AS at FROM workspaces
       UNION ALL SELECT max(updated_at) AS at FROM profiles
       UNION ALL SELECT max(checked_at) AS at FROM profile_facts
       UNION ALL SELECT max(created_at) AS at FROM jobs
       UNION ALL SELECT max(updated_at) AS at FROM notification_outbox
     ) history`,
  );
  const latestRestoredWriteAt = iso(latest.rows[0]?.at);

  const marker = await pool.query<{ created_at: Date }>(
    "SELECT created_at FROM workspaces WHERE id = $1",
    [markerWorkspaceId],
  );
  const markerCreatedAt = iso(marker.rows[0]?.created_at);
  const markerWorkspacePresent = marker.rowCount === 1;
  if (!markerWorkspacePresent) {
    issues.push("marker workspace written after the snapshot is missing");
  } else if (markerCreatedAt && recoveryPoint && new Date(markerCreatedAt) > recoveryPoint) {
    issues.push("marker workspace timestamp is after the chosen recovery point");
  }

  const latestDate = latestRestoredWriteAt ? new Date(latestRestoredWriteAt) : null;
  const recoveryLagSeconds =
    latestDate && recoveryPoint
      ? Math.max(0, Math.round((recoveryPoint.getTime() - latestDate.getTime()) / 1000))
      : null;
  const dataLossWindowSeconds =
    lastSource && recoveryPoint
      ? Math.max(0, Math.round((lastSource.getTime() - recoveryPoint.getTime()) / 1000))
      : null;

  return {
    verified: issues.length === 0,
    schemaVersion,
    counts,
    latestRestoredWriteAt,
    recoveryPoint: recoveryPoint.toISOString(),
    markerWorkspacePresent,
    markerCreatedAt,
    recoveryLagSeconds,
    lastSourceWriteAt: lastSource ? lastSource.toISOString() : null,
    dataLossWindowSeconds,
    rlsBypassAvailable,
    issues,
    checkedAt: (options.now ?? (() => new Date()))().toISOString(),
  };
}
