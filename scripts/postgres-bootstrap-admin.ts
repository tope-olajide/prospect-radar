import { requirePostgresStagingMigrationUrl } from "../src/db/postgres/config";
import { createPostgresPool } from "../src/db/postgres/pool";
import { bootstrapPlatformAdmin } from "../src/modules/admin/postgres";

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

async function main() {
  if (process.env.POSTGRES_STAGING_ENABLED !== "true") {
    throw new Error("Set POSTGRES_STAGING_ENABLED=true for this operator-only command");
  }
  const pool = createPostgresPool({ connectionString: requirePostgresStagingMigrationUrl(), max: 1 });
  try {
    const created = await bootstrapPlatformAdmin(pool, {
      email: requiredEnv("POSTGRES_ADMIN_BOOTSTRAP_EMAIL"),
      password: requiredEnv("POSTGRES_ADMIN_BOOTSTRAP_PASSWORD"),
      bootstrappedBy: requiredEnv("POSTGRES_ADMIN_BOOTSTRAP_OPERATOR"),
      reason: process.env.POSTGRES_ADMIN_BOOTSTRAP_REASON?.trim() || "Operator bootstrap",
    });
    console.log(`Bootstrapped platform owner ${created.adminUserId}`);
  } finally {
    await pool.end();
  }
}
main().catch((error) => {
  console.error("Platform admin bootstrap failed:", error instanceof Error ? error.message : "Unknown error");
  process.exit(1);
});
