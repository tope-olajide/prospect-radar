import { requirePostgresStagingMigrationUrl } from "../src/db/postgres/config";
import { createPostgresPool } from "../src/db/postgres/pool";
import {
  effectiveGeminiLimit,
  GEMINI_APPROVED_LIMITS,
  GEMINI_BUDGET_PERIODS,
} from "../src/modules/gemini/limits";

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

async function main() {
  if (process.env.POSTGRES_STAGING_ENABLED !== "true") {
    throw new Error("PostgreSQL staging mode is not enabled");
  }
  const workspaceId = argument("workspace");
  const enabled = argument("enabled") === "true";
  if (!workspaceId || !/^[0-9a-f-]{36}$/i.test(workspaceId)) {
    throw new Error("Pass --workspace <uuid>");
  }
  const configured: Record<(typeof GEMINI_BUDGET_PERIODS)[number], number> = {
    daily: 0,
    monthly: 0,
    total: 0,
  };
  for (const period of GEMINI_BUDGET_PERIODS) {
    const raw = argument(period);
    if (!raw || !/^\d+$/.test(raw)) {
      throw new Error(
        `Pass --${period} <non-negative integer> (approved cap: ${GEMINI_APPROVED_LIMITS[period]})`,
      );
    }
    configured[period] = effectiveGeminiLimit(period, Number(raw));
  }

  const pool = createPostgresPool({
    connectionString: requirePostgresStagingMigrationUrl(),
    max: 1,
  });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL row_security = off");
    for (const period of GEMINI_BUDGET_PERIODS) {
      await client.query(
        `INSERT INTO gemini_budgets
           (workspace_id, provider, unit_type, period, reset_policy, limit_units, enabled)
         VALUES ($1, 'gemini', 'request', $2, 'calendar_utc', $3, $4)
         ON CONFLICT (workspace_id, provider, period) DO UPDATE
           SET limit_units = EXCLUDED.limit_units,
               enabled = EXCLUDED.enabled,
               updated_at = now()`,
        [workspaceId, period, configured[period], enabled],
      );
    }
    await client.query("COMMIT");
    console.log(
      `Gemini budgets set for ${workspaceId}: daily=${configured.daily}, monthly=${configured.monthly}, lifetime=${configured.total}, enabled=${enabled}.`,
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
