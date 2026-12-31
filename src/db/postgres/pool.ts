import { Pool, type PoolClient } from "pg";
import { logEvent } from "@/lib/structured-log";
import { requirePostgresStagingDatabaseUrl } from "./config";

export type PostgresPoolOptions = {
  connectionString: string;
  max?: number;
  schema?: string;
};

export type PostgresTenantContext = {
  workspaceId: string;
  userId: string;
};

/**
 * Contexts other than a full tenant context are restricted to the auth
 * bootstrap paths. They expose one token or one exact login identifier at a
 * time and are always scoped to a single transaction.
 */
export type PostgresAccessContext = {
  workspaceId?: string | null;
  userId?: string | null;
  sessionTokenHash?: string | null;
  authTokenHash?: string | null;
  loginIdentifier?: string | null;
  workerId?: string | null;
  notificationTokenHash?: string | null;
  adminUserId?: string | null;
  adminSessionId?: string | null;
  adminLoginIdentifier?: string | null;
  adminSessionTokenHash?: string | null;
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

const CONTEXT_SETTINGS: Array<{
  key: keyof PostgresAccessContext;
  setting: string;
}> = [
  { key: "workspaceId", setting: "app.workspace_id" },
  { key: "userId", setting: "app.user_id" },
  { key: "sessionTokenHash", setting: "app.session_token_hash" },
  { key: "authTokenHash", setting: "app.auth_token_hash" },
  { key: "loginIdentifier", setting: "app.login_identifier" },
  { key: "workerId", setting: "app.worker_id" },
  { key: "notificationTokenHash", setting: "app.notification_token_hash" },
  { key: "adminUserId", setting: "app.admin_user_id" },
  { key: "adminSessionId", setting: "app.admin_session_id" },
  { key: "adminLoginIdentifier", setting: "app.admin_login_identifier" },
  { key: "adminSessionTokenHash", setting: "app.admin_session_token_hash" },
];

/**
 * Bind only the context fields supplied by server-side authentication. The
 * third set_config argument makes every value transaction-local. PostgreSQL
 * clears it on commit, rollback and connection return; a pool borrower never
 * inherits a previous tenant.
 */
export async function setPostgresContext(
  client: PoolClient,
  context: PostgresAccessContext,
): Promise<void> {
  for (const { key, setting } of CONTEXT_SETTINGS) {
    const value = context[key];
    if (value !== undefined && value !== null) {
      await client.query("SELECT set_config($1, $2, true)", [setting, value]);
    }
  }
}

/** Run one auth bootstrap read with only its narrow lookup context. */
export async function withPostgresContext<T>(
  pool: Pool,
  context: PostgresAccessContext,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  return runPostgresTransaction(pool, context, work);
}

/**
 * Bind a verified workspace and user to one checked-out connection for exactly
 * one transaction. Callers must derive both values from a verified session and
 * membership check, never from a client-supplied workspace id.
 */
export async function withPostgresTransaction<T>(
  pool: Pool,
  tenant: PostgresTenantContext | null,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  return runPostgresTransaction(pool, tenant, work);
}

async function runPostgresTransaction<T>(
  pool: Pool,
  context: PostgresAccessContext | null,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let releaseError: Error | undefined;
  try {
    await client.query("BEGIN");
    if (context) await setPostgresContext(client, context);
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
