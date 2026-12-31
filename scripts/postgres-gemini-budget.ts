import { requirePostgresStagingMigrationUrl } from "../src/db/postgres/config";
import { createPostgresPool } from "../src/db/postgres/pool";

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

async function main() {
  if (process.env.POSTGRES_STAGING_ENABLED !== "true") {
    throw new Error("PostgreSQL staging mode is not enabled");
  }
  const workspaceId = argument("workspace");
  const limitValue = argument("limit");
  const period = argument("period") ?? "monthly";
  const enabled = argument("enabled") === "true";
  if (!workspaceId || !/^[0-9a-f-]{36}$/i.test(workspaceId)) {
    throw new Error("Pass --workspace <uuid>");
  }
  if (!limitValue || !/^\d+$/.test(limitValue)) {
    throw new Error("Pass --limit <non-negative integer>");
  }
  if (!["daily", "monthly", "total"].includes(period)) {
    throw new Error("--period must be daily, monthly or total");
  }

  const pool = createPostgresPool({
    connectionString: requirePostgresStagingMigrationUrl(),
    max: 1,
  });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL row_security = off");
    await client.query(
      `INSERT INTO gemini_budgets
         (workspace_id, provider, unit_type, period, reset_policy, limit_units, enabled)
       VALUES ($1, 'gemini', 'request', $2, 'calendar_utc', $3, $4)
       ON CONFLICT (workspace_id, provider) DO UPDATE
         SET period = EXCLUDED.period,
             limit_units = EXCLUDED.limit_units,
             enabled = EXCLUDED.enabled,
             updated_at = now()`,
      [workspaceId, period, Number(limitValue), enabled],
    );
    await client.query("COMMIT");
    console.log(
      `Gemini budget set for ${workspaceId}: ${limitValue} request units per ${period}, enabled=${enabled}.`,
    );
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(
    "Gemini budget command failed:",
    error instanceof Error ? error.message : "Unknown error",
  );
  process.exit(1);
});
