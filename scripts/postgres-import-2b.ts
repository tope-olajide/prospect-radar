import { requirePostgresStagingMigrationUrl } from "../src/db/postgres/config";
import { importLegacy2B } from "../src/db/postgres/import-2b";
import { createPostgresPool } from "../src/db/postgres/pool";

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index < 0) return undefined;
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(`${name} requires a value`);
  }
  return value;
}

async function main() {
  if (process.env.POSTGRES_STAGING_ENABLED !== "true") {
    throw new Error("Set POSTGRES_STAGING_ENABLED=true for this staging-only command");
  }
  if (process.argv.includes("--help")) {
    console.log(
      "Usage: npm run postgres:import-2b -- --source <read-only-sqlite-snapshot> [--dry-run]",
    );
    return;
  }

  const sourcePath =
    argument("--source")?.trim() ||
    process.env.POSTGRES_STAGING_IMPORT_SOURCE?.trim();
  if (!sourcePath) throw new Error("Provide --source or POSTGRES_STAGING_IMPORT_SOURCE");
  const dryRun = process.argv.includes("--dry-run");

  const pool = createPostgresPool({
    connectionString: requirePostgresStagingMigrationUrl(),
    max: 1,
  });
  try {
    const report = await importLegacy2B(pool, { sourcePath, dryRun });
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(
    "Slice 2B import failed:",
    error instanceof Error ? error.message : "Unknown error",
  );
  process.exit(1);
});
