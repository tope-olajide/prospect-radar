import { requirePostgresStagingMigrationUrl } from "../src/db/postgres/config";
import { createPostgresPool } from "../src/db/postgres/pool";
import { verifyLegacyEtl } from "../src/db/postgres/verify-etl";

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index < 0) return undefined;
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(name + " requires a value");
  }
  return value;
}

async function main() {
  if (process.argv.includes("--help")) {
    console.log(
      "Usage: npm run postgres:verify-etl -- --source-2a <snapshot.sqlite> [--source-2b <snapshot.sqlite>]\n" +
        "Or set POSTGRES_STAGING_IMPORT_SOURCE and POSTGRES_STAGING_IMPORT_SOURCE_2B.\n" +
        "Runs both importers in dry-run transactions against POSTGRES_STAGING_MIGRATION_URL.\n" +
        "Prints counts, identifier totals and digests only; never row content or credentials.",
    );
    return;
  }
  const source2a =
    argument("--source-2a")?.trim() || process.env.POSTGRES_STAGING_IMPORT_SOURCE?.trim();
  const source2b =
    argument("--source-2b")?.trim() || process.env.POSTGRES_STAGING_IMPORT_SOURCE_2B?.trim();
  if (!source2a) throw new Error("Provide --source-2a or POSTGRES_STAGING_IMPORT_SOURCE");

  const pool = createPostgresPool({
    connectionString: requirePostgresStagingMigrationUrl(),
    max: 1,
  });
  try {
    const report = await verifyLegacyEtl(pool, { source2a, source2b });
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(
    "ETL verification failed:",
    error instanceof Error ? error.message : "Unknown error",
  );
  process.exit(1);
});
