import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type { Pool } from "pg";
import { logEvent } from "@/lib/structured-log";

export type PostgresMigration = {
  version: string;
  name: string;
  sql: string;
  checksum: string;
};

const MIGRATION_LOCK = "prospect-radar-postgres-migrations";

function checksum(sql: string): string {
  return createHash("sha256").update(sql, "utf8").digest("hex");
}

export function readPostgresMigrations(directory?: string): PostgresMigration[] {
  const migrationsDirectory =
    directory ?? fileURLToPath(new URL("./migrations/", import.meta.url));
  return readdirSync(migrationsDirectory)
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => {
      const sql = readFileSync(path.join(migrationsDirectory, file), "utf8");
      const match = /^(\d{4})_(.+)\.sql$/.exec(file);
      if (!match) {
        throw new Error(`PostgreSQL migration filename is invalid: ${file}`);
      }
      return {
        version: match[1],
        name: match[2].replaceAll("_", "-"),
        sql,
        checksum: checksum(sql),
      };
    });
}

export type MigrationResult = {
  applied: string[];
  alreadyApplied: string[];
};

/**
 * One transaction holds the advisory lock while it verifies every previously
 * applied checksum and applies all pending migrations. A fresh database gets
 * the same ordered baseline; a second run is a no-op.
 */
export async function runPostgresMigrations(
  pool: Pool,
  migrations: PostgresMigration[] = readPostgresMigrations(),
): Promise<MigrationResult> {
  const byVersion = new Map<string, PostgresMigration>();
  for (const migration of migrations) {
    if (!/^\d{4}$/.test(migration.version)) {
      throw new Error(`Invalid PostgreSQL migration version: ${migration.version}`);
    }
    if (byVersion.has(migration.version)) {
      throw new Error(`Duplicate PostgreSQL migration version: ${migration.version}`);
    }
    byVersion.set(migration.version, migration);
  }
  if (migrations.length === 0) {
    throw new Error("No PostgreSQL migrations found");
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [MIGRATION_LOCK]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS postgres_migrations (
        version text PRIMARY KEY,
        name text NOT NULL,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const ledger = await client.query<{
      version: string;
      name: string;
      checksum: string;
    }>("SELECT version, name, checksum FROM postgres_migrations ORDER BY version");

    for (const row of ledger.rows) {
      const migration = byVersion.get(row.version);
      if (!migration) {
        throw new Error(
          `Applied PostgreSQL migration ${row.version} is missing from the migration set`,
        );
      }
      if (row.checksum !== migration.checksum) {
        throw new Error(
          `PostgreSQL migration checksum mismatch for version ${row.version}`,
        );
      }
    }

    const alreadyApplied = new Set(ledger.rows.map((row) => row.version));
    const applied: string[] = [];
    for (const migration of migrations) {
      if (alreadyApplied.has(migration.version)) continue;
      await client.query(migration.sql);
      await client.query(
        "INSERT INTO postgres_migrations (version, name, checksum) VALUES ($1, $2, $3)",
        [migration.version, migration.name, migration.checksum],
      );
      applied.push(migration.version);
    }

    await client.query("COMMIT");
    if (applied.length > 0) {
      logEvent("postgres_migrations_applied", { count: applied.length });
    }
    return {
      applied,
      alreadyApplied: ledger.rows.map((row) => row.version),
    };
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // The original migration error is the useful report.
    }
    logEvent("postgres_migrations_failed", {
      error: error instanceof Error ? error.name : "UnknownError",
    });
    throw error;
  } finally {
    client.release();
  }
}
