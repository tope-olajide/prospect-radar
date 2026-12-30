import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withPostgresTransaction } from "@/db/postgres/pool";
import {
  readPostgresMigrations,
  runPostgresMigrations,
} from "@/db/postgres/migrations";
import {
  createIsolatedPostgres,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;

describePg("PostgreSQL migration runner", () => {
  let isolated: IsolatedPostgres;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
  });

  afterAll(async () => {
    await isolated.teardown();
  });

  it("applies the current baseline once and is a no-op on rerun", async () => {
    const first = await runPostgresMigrations(isolated.pool);
    expect(first.applied).toEqual(["0001"]);
    expect(first.alreadyApplied).toEqual([]);

    const second = await runPostgresMigrations(isolated.pool);
    expect(second.applied).toEqual([]);
    expect(second.alreadyApplied).toEqual(["0001"]);

    const tables = await isolated.pool.query<{ table_name: string }>(
      `SELECT table_name
         FROM information_schema.tables
        WHERE table_schema = $1
        ORDER BY table_name`,
      [isolated.schema],
    );
    expect(tables.rows.map((row) => row.table_name)).toEqual([
      "auth_throttle",
      "postgres_migrations",
      "sessions",
      "users",
      "workspace_memberships",
      "workspaces",
    ]);

    const types = await isolated.pool.query<{ column_name: string; data_type: string }>(
      `SELECT column_name, data_type
         FROM information_schema.columns
        WHERE table_schema = $1 AND table_name = 'sessions'
          AND column_name IN ('id', 'user_id', 'workspace_id', 'expires_at')
        ORDER BY column_name`,
      [isolated.schema],
    );
    expect(types.rows).toEqual([
      { column_name: "expires_at", data_type: "timestamp with time zone" },
      { column_name: "id", data_type: "uuid" },
      { column_name: "user_id", data_type: "uuid" },
      { column_name: "workspace_id", data_type: "uuid" },
    ]);
  });

  it("fails when a previously applied migration checksum is altered", async () => {
    const migration = readPostgresMigrations()[0];
    await expect(
      runPostgresMigrations(isolated.pool, [
        { ...migration, checksum: "0".repeat(64) },
      ]),
    ).rejects.toThrow("checksum mismatch");
  });

  it("serializes concurrent fresh runs with one advisory lock", async () => {
    const fresh = await createIsolatedPostgres();
    try {
      const [left, right] = await Promise.all([
        runPostgresMigrations(fresh.pool),
        runPostgresMigrations(fresh.pool),
      ]);
      const applied = [...left.applied, ...right.applied];
      expect(applied).toEqual(["0001"]);
      expect(left.alreadyApplied.length + right.alreadyApplied.length).toBe(1);
    } finally {
      await fresh.teardown();
    }
  });

  it("binds tenant context per transaction and clears it after release", async () => {
    const oneConnection = await createIsolatedPostgres();
    try {
      await runPostgresMigrations(oneConnection.pool);
      const workspaceA = randomUUID();
      const workspaceB = randomUUID();
      await oneConnection.pool.query(
        "INSERT INTO workspaces (id, name) VALUES ($1, 'Workspace A'), ($2, 'Workspace B')",
        [workspaceA, workspaceB],
      );

      const readContext = async (workspaceId: string) =>
        withPostgresTransaction(oneConnection.pool, workspaceId, async (client) => {
          await client.query("SELECT pg_sleep(0.05)");
          const result = await client.query<{ workspaceId: string | null }>(
            "SELECT current_setting('app.workspace_id', true) AS \"workspaceId\"",
          );
          return result.rows[0].workspaceId;
        });

      const [contextA, contextB] = await Promise.all([
        readContext(workspaceA),
        readContext(workspaceB),
      ]);
      expect(contextA).toBe(workspaceA);
      expect(contextB).toBe(workspaceB);

      const afterRelease = await oneConnection.pool.query<{ workspaceId: string }>(
        "SELECT current_setting('app.workspace_id', true) AS \"workspaceId\"",
      );
      expect(afterRelease.rows[0].workspaceId).not.toBe(workspaceA);
      expect(afterRelease.rows[0].workspaceId).not.toBe(workspaceB);
    } finally {
      await oneConnection.teardown();
    }
  });

  it("rolls back an interrupted transaction and releases its connection", async () => {
    const rollbackId = randomUUID();
    await expect(
      withPostgresTransaction(isolated.pool, null, async (client) => {
        await client.query(
          "INSERT INTO workspaces (id, name) VALUES ($1, 'Rolled back')",
          [rollbackId],
        );
        throw new Error("interrupted request");
      }),
    ).rejects.toThrow("interrupted request");

    const after = await isolated.pool.query("SELECT 1 FROM workspaces WHERE id = $1", [
      rollbackId,
    ]);
    expect(after.rowCount).toBe(0);
  });
});
