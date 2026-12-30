import { randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { createPostgresPool } from "@/db/postgres/pool";

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? "";

export type IsolatedPostgres = {
  admin: Pool;
  pool: Pool;
  schema: string;
  teardown: () => Promise<void>;
};

export type RuntimePostgresRole = {
  pool: Pool;
  role: string;
  connectionString: string;
  teardown: () => Promise<void>;
};

/** One disposable schema per test file; never drops the shared public schema. */
export async function createIsolatedPostgres(): Promise<IsolatedPostgres> {
  if (!TEST_DATABASE_URL) {
    throw new Error("TEST_DATABASE_URL is required for PostgreSQL integration tests");
  }
  const admin = createPostgresPool({ connectionString: TEST_DATABASE_URL, max: 2 });
  const schema = `pr_test_${randomBytes(6).toString("hex")}`;
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = createPostgresPool({
    connectionString: TEST_DATABASE_URL,
    schema,
    max: 5,
  });
  return {
    admin,
    pool,
    schema,
    teardown: async () => {
      await pool.end();
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      await admin.end();
    },
  };
}

/**
 * Create a login role in the test database that is not the table owner and has
 * no RLS bypass. This mirrors the non-owner runtime role used by the app and is
 * intentionally capable of DML so RLS, not a missing grant, is under test.
 */
export async function createRuntimePostgresRole(
  isolated: IsolatedPostgres,
): Promise<RuntimePostgresRole> {
  const role = `pr_runtime_${randomBytes(6).toString("hex")}`;
  const password = randomBytes(18).toString("hex");
  await isolated.admin.query(
    `CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
       NOINHERIT NOBYPASSRLS PASSWORD '${password}'`,
  );
  await isolated.admin.query(`GRANT USAGE ON SCHEMA ${isolated.schema} TO ${role}`);
  await isolated.admin.query(
    `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${isolated.schema}
       TO ${role}`,
  );
  await isolated.admin.query(
    `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${isolated.schema} TO ${role}`,
  );
  await isolated.admin.query(
    `GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${isolated.schema} TO ${role}`,
  );

  const url = new URL(TEST_DATABASE_URL);
  url.username = role;
  url.password = password;
  const pool = createPostgresPool({
    connectionString: url.toString(),
    schema: isolated.schema,
    max: 4,
  });

  return {
    pool,
    role,
    connectionString: url.toString(),
    teardown: async () => {
      await pool.end();
      await isolated.admin.query(`DROP OWNED BY ${role}`);
      await isolated.admin.query(`DROP ROLE ${role}`);
    },
  };
}
