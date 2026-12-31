import { requirePostgresStagingDatabaseUrl } from "../src/db/postgres/config";
import { createPostgresPool } from "../src/db/postgres/pool";
import { verifyRollbackCompatibility } from "../src/db/postgres/rollback-compatibility";

async function main() {
  if (process.argv.includes("--help")) {
    console.log(
      "Usage: npm run postgres:rollback-rehearsal\n" +
        "Verifies the preserved schema still satisfies the previous app version\n" +
        "using POSTGRES_STAGING_DATABASE_URL (runtime role). Read-only; never drops writes.",
    );
    return;
  }
  const pool = createPostgresPool({
    connectionString: requirePostgresStagingDatabaseUrl(),
    max: 1,
  });
  try {
    const report = await verifyRollbackCompatibility(pool);
    console.log(JSON.stringify(report, null, 2));
    if (!report.compatible) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(
    "Rollback compatibility rehearsal failed:",
    error instanceof Error ? error.message : "Unknown error",
  );
  process.exit(1);
});
