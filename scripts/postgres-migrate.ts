import { requirePostgresStagingMigrationUrl } from "../src/db/postgres/config";
import { runPostgresMigrations } from "../src/db/postgres/migrations";
import { createPostgresPool } from "../src/db/postgres/pool";

async function main() {
  const pool = createPostgresPool({
    connectionString: requirePostgresStagingMigrationUrl(),
    max: 1,
  });
  try {
    const result = await runPostgresMigrations(pool);
    if (result.applied.length === 0) {
      console.log("PostgreSQL migrations already applied; no changes.");
    } else {
      console.log(`Applied PostgreSQL migrations: ${result.applied.join(", ")}`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(
    "PostgreSQL migration command failed:",
    error instanceof Error ? error.message : "Unknown error",
  );
  process.exit(1);
});
