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
