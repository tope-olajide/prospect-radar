import { Pool } from "pg";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { createPostgresPool } from "@/db/postgres/pool";
import { bootstrapStagingOwner } from "@/modules/auth/postgres";

const USERNAME = "legacy-slice3-e2e-owner";
const PASSWORD = "Legacy-Slice3-staging-password-42";
const EMAIL = "legacy-slice3-e2e@example.test";

async function main() {
  if (process.env.POSTGRES_STAGING_ENABLED !== "true") {
    throw new Error("Set POSTGRES_STAGING_ENABLED=true for the staging E2E setup");
  }
  const databaseUrl = process.env.POSTGRES_STAGING_DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("Set POSTGRES_STAGING_DATABASE_URL for the staging E2E setup");
  }
  const parsed = new URL(databaseUrl);
  if (!["127.0.0.1", "localhost", "::1"].includes(parsed.hostname)) {
    throw new Error("The staging E2E setup only accepts a disposable local database");
  }
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!/^pr_e2e_[a-z0-9_]+$/.test(databaseName)) {
    throw new Error("The staging E2E database name must start with pr_e2e_");
  }

  const admin = new Pool({ connectionString: databaseUrl, max: 2 });
  try {
    await admin.query("DROP SCHEMA IF EXISTS public CASCADE");
    await admin.query("CREATE SCHEMA public");
    const pool = createPostgresPool({ connectionString: databaseUrl, max: 4 });
    try {
      const migrated = await runPostgresMigrations(pool);
      const owner = await bootstrapStagingOwner(pool, {
        email: EMAIL,
        username: USERNAME,
        password: PASSWORD,
        workspaceName: "Legacy Slice 3 E2E workspace",
      });
      console.log(
        JSON.stringify({
          seeded: true,
          database: databaseName,
          username: USERNAME,
          password: PASSWORD,
          email: EMAIL,
          migrations: migrated.applied,
          legacyWorkspaceId: owner.workspaceId,
        }),
      );
    } finally {
      await pool.end();
    }
  } finally {
    await admin.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
