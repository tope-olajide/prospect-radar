import { Pool, type PoolClient } from "pg";
import { logEvent } from "@/lib/structured-log";
import { requirePostgresStagingDatabaseUrl } from "./config";

export type PostgresPoolOptions = {
  connectionString: string;
  max?: number;
  schema?: string;
};

function validateSchema(schema: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(schema)) {
    throw new Error("PostgreSQL schema must be a simple lower-case identifier");
  }
  return schema;
}

function isLocalHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

/**
 * Create a bounded pool. Non-local connections always verify TLS; local
 * disposable test clusters can opt out implicitly by using a loopback host.
 * The application code never receives a migration role or a Neon API key.
 */
export function createPostgresPool(options: PostgresPoolOptions): Pool {
  const url = new URL(options.connectionString);
  const schema = options.schema ? validateSchema(options.schema) : undefined;
  const pool = new Pool({
    connectionString: options.connectionString,
    max: options.max ?? 5,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    ssl: isLocalHost(url.hostname) ? undefined : { rejectUnauthorized: true },
    options: schema ? `-c search_path=${schema}` : undefined,
  });
  pool.on("error", (error) => {
    logEvent("postgres_pool_error", { error: error.name });
  });
  return pool;
}

type GlobalWithPostgres = typeof globalThis & {
  __prospectRadarPostgresPool?: Pool;
};

/** One process-wide pool, including across Next.js development reloads. */
export function getPostgresStagingPool(): Pool {
  const holder = globalThis as GlobalWithPostgres;
  if (!holder.__prospectRadarPostgresPool) {
    holder.__prospectRadarPostgresPool = createPostgresPool({
      connectionString: requirePostgresStagingDatabaseUrl(),
      schema:
        process.env.NODE_ENV === "test"
          ? process.env.POSTGRES_STAGING_TEST_SCHEMA
          : undefined,
    });
  }
  return holder.__prospectRadarPostgresPool;
}

export async function closePostgresStagingPool(): Promise<void> {
  const holder = globalThis as GlobalWithPostgres;
  const pool = holder.__prospectRadarPostgresPool;
  delete holder.__prospectRadarPostgresPool;
  if (pool) await pool.end();
}

/**
 * Bind a workspace to one checked-out connection for exactly one transaction.
 * SET LOCAL / set_config(..., true) guarantees the value is not reused by the
 * next request that receives this pooled connection.
 */
export async function withPostgresTransaction<T>(
  pool: Pool,
  workspaceId: string | null,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let releaseError: Error | undefined;
  try {
    await client.query("BEGIN");
    if (workspaceId) {
      await client.query("SELECT set_config('app.workspace_id', $1, true)", [
        workspaceId,
      ]);
    }
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      releaseError = error instanceof Error ? error : new Error("Transaction failed");
    }
    throw error;
  } finally {
    client.release(releaseError);
  }
}
