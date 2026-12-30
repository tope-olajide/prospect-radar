import {
  requirePostgresStagingMigrationUrl,
} from "../src/db/postgres/config";
import { createPostgresPool } from "../src/db/postgres/pool";
import { bootstrapStagingOwner } from "../src/modules/auth/postgres";

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

async function main() {
  if (process.env.POSTGRES_STAGING_ENABLED !== "true") {
    throw new Error("Set POSTGRES_STAGING_ENABLED=true for this staging-only command");
  }
  const email = requiredEnv("POSTGRES_STAGING_BOOTSTRAP_EMAIL");
  const username = process.env.POSTGRES_STAGING_BOOTSTRAP_USERNAME?.trim() || undefined;
  const password = requiredEnv("POSTGRES_STAGING_BOOTSTRAP_PASSWORD");
  const workspaceName =
    process.env.POSTGRES_STAGING_BOOTSTRAP_WORKSPACE?.trim() || "Staging workspace";
  const connectionString =
    process.env.POSTGRES_STAGING_BOOTSTRAP_DATABASE_URL?.trim() ||
    requirePostgresStagingMigrationUrl();
  const pool = createPostgresPool({ connectionString, max: 1 });
  try {
    const created = await bootstrapStagingOwner(pool, {
      email,
      username,
      password,
      workspaceName,
    });
    console.log(`Created staging owner workspace ${created.workspaceId}`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(
    "Staging owner bootstrap failed:",
    error instanceof Error ? error.message : "Unknown error",
  );
  process.exit(1);
});
