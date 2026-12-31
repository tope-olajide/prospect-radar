import { requirePostgresStagingMigrationUrl } from "../src/db/postgres/config";
import { createPostgresPool } from "../src/db/postgres/pool";
import { assignPlatformAdminRole } from "../src/modules/admin/postgres";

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
    const roleValue = requiredEnv("POSTGRES_ADMIN_ROLE");
    if (roleValue !== "platform_owner" && roleValue !== "platform_operator") {
      throw new Error("POSTGRES_ADMIN_ROLE must be platform_owner or platform_operator");
    }
    const result = await assignPlatformAdminRole(pool, {
      actorAdminUserId: requiredEnv("POSTGRES_ADMIN_ACTOR_ID"),
      targetAdminUserId: requiredEnv("POSTGRES_ADMIN_TARGET_ID"),
      role: roleValue,
      reason: requiredEnv("POSTGRES_ADMIN_ROLE_REASON"),
    });
    console.log(`Assigned ${result.role} to ${result.adminUserId}`);
  } finally {
    await pool.end();
  }
}
main().catch((error) => {
  console.error("Platform admin role assignment failed:", error instanceof Error ? error.message : "Unknown error");
  process.exit(1);
});
