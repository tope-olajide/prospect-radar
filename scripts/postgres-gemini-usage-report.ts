import { requirePostgresStagingMigrationUrl } from "../src/db/postgres/config";
import { createPostgresPool } from "../src/db/postgres/pool";

async function main() {
  if (process.env.POSTGRES_STAGING_ENABLED !== "true") {
    throw new Error("PostgreSQL staging mode is not enabled");
  }
  const pool = createPostgresPool({
    connectionString: requirePostgresStagingMigrationUrl(),
    max: 1,
  });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL row_security = off");
    const result = await client.query<{
      workspace_id: string;
      provider: string;
      model: string;
      operation: string;
      status: string;
      requests: string;
      units: string;
      first_seen: Date;
      last_seen: Date;
    }>(
      `SELECT workspace_id::text AS workspace_id, provider, model, operation, status,
              count(*)::text AS requests,
              COALESCE(SUM(COALESCE(actual_units, estimated_units, units)), 0)::text AS units,
              min(created_at) AS first_seen,
              max(COALESCE(settled_at, updated_at)) AS last_seen
         FROM usage_ledger
        WHERE provider = 'gemini' AND request_id IS NOT NULL
        GROUP BY workspace_id, provider, model, operation, status
        ORDER BY workspace_id, model, operation, status`,
    );
    await client.query("COMMIT");
    console.log(
      JSON.stringify(
        result.rows.map(({ first_seen, last_seen, ...row }) => ({
          ...row,
          requests: Number(row.requests),
          units: Number(row.units),
          firstSeen: first_seen.toISOString(),
          lastSeen: last_seen.toISOString(),
        })),
        null,
        2,
      ),
    );
    console.log(
      "This report contains only aggregate usage identifiers and contains no prompts or tenant content.",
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
    "Gemini usage report failed:",
    error instanceof Error ? error.message : "Unknown error",
  );
  process.exit(1);
});
