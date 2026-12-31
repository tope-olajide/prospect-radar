import type { Pool } from "pg";

type ColumnManifest = { table: string; columns: string[] };

/**
 * Schema surface used by the previous application deployment (Slices 1-9).
 * Rollback rehearsals confirm these tables/columns remain after later additive
 * migrations. Keep this list conservative and stable.
 */
export const ROLLBACK_REQUIRED_SCHEMA: ColumnManifest[] = [
  { table: "users", columns: ["id", "username", "email", "password_hash", "created_at"] },
  { table: "workspaces", columns: ["id", "name", "created_at", "updated_at"] },
  { table: "workspace_memberships", columns: ["workspace_id", "user_id", "role"] },
  { table: "sessions", columns: ["id", "user_id", "workspace_id", "token_hash", "expires_at", "revoked_at"] },
  { table: "profiles", columns: ["id", "workspace_id", "updated_at"] },
  { table: "profile_facts", columns: ["id", "workspace_id", "profile_id", "status", "checked_at"] },
  { table: "evidence_items", columns: ["id", "workspace_id", "status"] },
  { table: "opportunities", columns: ["id", "workspace_id", "stage", "updated_at"] },
  { table: "jobs", columns: ["id", "workspace_id", "state", "created_at", "updated_at"] },
  { table: "outbox", columns: ["id", "workspace_id", "status"] },
  { table: "worker_leases", columns: ["id", "workspace_id", "job_id", "token", "expires_at"] },
  { table: "box_connections", columns: ["id", "workspace_id"] },
  { table: "gemini_budgets", columns: ["workspace_id"] },
  { table: "notification_outbox", columns: ["id", "workspace_id", "status", "updated_at"] },
];

export const ROLLBACK_REQUIRED_PRIVILEGES: Array<{ table: string; privilege: "SELECT" }> = [
  { table: "users", privilege: "SELECT" },
  { table: "workspaces", privilege: "SELECT" },
  { table: "profiles", privilege: "SELECT" },
  { table: "profile_facts", privilege: "SELECT" },
  { table: "jobs", privilege: "SELECT" },
  { table: "sessions", privilege: "SELECT" },
  { table: "notification_outbox", privilege: "SELECT" },
];

/**
 * Public schema objects introduced by each migration. The runtime role is
 * intentionally denied SELECT on postgres_migrations, so the rollback check
 * infers applied versions from these relations instead. Keep this list aligned
 * with migrations that add an observable table, index or constraint.
 */
export const ROLLBACK_MIGRATION_PROBES: Array<{ version: string; relation: string }> = [
  { version: "0015", relation: "operations_worker_heartbeats" },
  { version: "0014", relation: "platform_admin_users" },
  { version: "0013", relation: "notification_outbox" },
  { version: "0011", relation: "gemini_budgets" },
  { version: "0010", relation: "box_connections" },
  { version: "0009", relation: "tracks_workspace_type_key" },
  { version: "0008", relation: "profile_facts_confirmed_label_unique" },
  { version: "0003", relation: "evidence_files" },
  { version: "0002", relation: "profiles" },
  { version: "0001", relation: "users" },
];

export type RollbackCompatibilityReport = {
  compatible: boolean;
  schemaVersion: string | null;
  appliedMigrations: string[];
  missingTables: string[];
  missingColumns: string[];
  missingPrivileges: string[];
  checkedAt: string;
};

/**
 * Verify the preserved schema still supports the previous application version.
 * This is a read-only metadata check; it never writes or drops data.
 */
export async function verifyRollbackCompatibility(
  pool: Pool,
  options: { now?: () => Date } = {},
): Promise<RollbackCompatibilityReport> {
  const appliedMigrations: string[] = [];
  for (const probe of ROLLBACK_MIGRATION_PROBES) {
    const relation = await pool.query<{ exists: boolean }>(
      "SELECT to_regclass($1) IS NOT NULL AS exists",
      [probe.relation],
    );
    if (relation.rows[0]?.exists) appliedMigrations.push(probe.version);
  }
  appliedMigrations.sort();
  const schemaVersion = appliedMigrations.at(-1) ?? null;

  const missingTables: string[] = [];
  const missingColumns: string[] = [];
  for (const entry of ROLLBACK_REQUIRED_SCHEMA) {
    const table = await pool.query<{ exists: boolean }>(
      "SELECT to_regclass($1) IS NOT NULL AS exists",
      [entry.table],
    );
    if (!table.rows[0]?.exists) {
      missingTables.push(entry.table);
      continue;
    }
    const columns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = $1`,
      [entry.table],
    );
    const present = new Set(columns.rows.map((row) => row.column_name));
    for (const column of entry.columns) {
      if (!present.has(column)) missingColumns.push(entry.table + "." + column);
    }
  }

  const missingPrivileges: string[] = [];
  for (const entry of ROLLBACK_REQUIRED_PRIVILEGES) {
    const privilege = await pool.query<{ allowed: boolean }>(
      "SELECT has_table_privilege(current_user, $1, $2) AS allowed",
      [entry.table, entry.privilege],
    );
    if (privilege.rows[0]?.allowed !== true) {
      missingPrivileges.push(entry.table + ":" + entry.privilege);
    }
  }

  // Migrations 0001-0013 are the previous deployment's baseline. The runtime
  // role cannot read postgres_migrations, so verify them via schema probes.
  for (const required of ["0001", "0009", "0013"]) {
    if (!appliedMigrations.includes(required)) {
      missingColumns.push("migration-probe:" + required);
    }
  }

  return {
    compatible:
      missingTables.length === 0 &&
      missingColumns.length === 0 &&
      missingPrivileges.length === 0,
    schemaVersion,
    appliedMigrations,
    missingTables,
    missingColumns,
    missingPrivileges,
    checkedAt: (options.now ?? (() => new Date()))().toISOString(),
  };
}
