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
    expect(first.applied).toEqual([
      "0001", "0002", "0003", "0004", "0005", "0006",
      "0007", "0008", "0009", "0010", "0011", "0012", "0013", "0014", "0015",
      "0016",
      "0017",
      "0018",
    ]);
    expect(first.alreadyApplied).toEqual([]);

    const second = await runPostgresMigrations(isolated.pool);
    expect(second.applied).toEqual([]);
    expect(second.alreadyApplied).toEqual([
      "0001", "0002", "0003", "0004", "0005", "0006",
      "0007", "0008", "0009", "0010", "0011", "0012", "0013", "0014", "0015",
      "0016",
      "0017",
      "0018",
    ]);

    const tables = await isolated.pool.query<{ table_name: string }>(
      `SELECT table_name
         FROM information_schema.tables
        WHERE table_schema = $1
        ORDER BY table_name`,
      [isolated.schema],
    );
    expect(tables.rows.map((row) => row.table_name)).toEqual([
      "auth_throttle",
      "auth_tokens",
      "box_connections",
      "box_folders",
      "box_oauth_states",
      "business_signals",
      "connector_readiness",
      "document_revisions",
      "evidence_files",
      "evidence_items",
      "fact_evidence",
      "gemini_budgets",
      "gemini_consents",
      "gemini_request_results",
      "generated_document_facts",
      "generated_documents",
      "jobs",
      "legacy_aliases",
      "notification_items",
      "notification_outbox",
      "notification_outbox_items",
      "notification_settings",
      "notification_tokens",
      "onboarding_state",
      "operations_worker_heartbeats",
      "opportunities",
      "opportunity_tracks",
      "outbox",
      "packets",
      "pipeline_records",
      "pipeline_stage_events",
      "platform_admin_audit",
      "platform_admin_bootstrap",
      "platform_admin_mfa",
      "platform_admin_recovery_codes",
      "platform_admin_sessions",
      "platform_admin_users",
      "postgres_migrations",
      "profile_facts",
      "profiles",
      "provider_cache",
      "provider_contribution_refs",
      "provider_contributions",
      "provider_policies",
      "review_flags",
      "run_jobs",
      "run_steps",
      "runs",
      "sessions",
      "source_observations",
      "tracks",
      "usage_ledger",
      "users",
      "worker_leases",
      "workspace_admin_controls",
      "workspace_admin_metrics",
      "workspace_memberships",
      "workspace_schedules",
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

  it("rejects a 2A fact or track whose profile belongs to another workspace", async () => {
    const workspaceA = randomUUID();
    const workspaceB = randomUUID();
    await isolated.pool.query(
      `INSERT INTO workspaces (id, name) VALUES
         ($1, 'Tenant A'), ($2, 'Tenant B')`,
      [workspaceA, workspaceB],
    );
    const profileA = randomUUID();
    const profileB = randomUUID();
    await isolated.pool.query(
      `INSERT INTO profiles (id, workspace_id, updated_at) VALUES
         ($1, $2, now()), ($3, $4, now())`,
      [profileA, workspaceA, profileB, workspaceB],
    );

    await expect(
      isolated.pool.query(
        `INSERT INTO profile_facts
           (id, workspace_id, profile_id, type, key, value_json, source_type,
            confidence, status, checked_at)
         VALUES ($1, $2, $3, 'skill', 'Cross-tenant', '"nope"'::jsonb,
                 'manual', '1', 'confirmed', now())`,
        [randomUUID(), workspaceA, profileB],
      ),
    ).rejects.toThrow(/profile_facts_profile_workspace/);

    await expect(
      isolated.pool.query(
        `INSERT INTO tracks
           (id, workspace_id, profile_id, type, active, preferences_json,
            scoring_weights_json, search_strategy_json, updated_at)
         VALUES ($1, $2, $3, 'career', false, '{}'::jsonb, '{}'::jsonb,
                 '{}'::jsonb, now())`,
        [randomUUID(), workspaceA, profileB],
      ),
    ).rejects.toThrow(/tracks_profile_workspace/);

    const ownFact = await isolated.pool.query(
      `INSERT INTO profile_facts
         (id, workspace_id, profile_id, type, key, value_json, source_type,
          confidence, status, checked_at)
       VALUES ($1, $2, $3, 'skill', 'Own tenant', '"yes"'::jsonb,
               'manual', '1', 'confirmed', now())`,
      [randomUUID(), workspaceA, profileA],
    );
    expect(ownFact.rowCount).toBe(1);
  });

  it("applies later additive migrations to an existing 2A schema without replaying earlier batches", async () => {
    const existing = await createIsolatedPostgres();
    try {
      const migrations = readPostgresMigrations();
      const first = await runPostgresMigrations(
        existing.pool,
        migrations.filter((migration) => ["0001", "0002"].includes(migration.version)),
      );
      expect(first.applied).toEqual(["0001", "0002"]);
      const workspaceId = randomUUID();
      await existing.pool.query(
        "INSERT INTO workspaces (id, name) VALUES ($1, 'Existing staging workspace')",
        [workspaceId],
      );

      const second = await runPostgresMigrations(existing.pool);
      expect(second.applied).toEqual([
        "0003", "0004", "0005", "0006", "0007", "0008", "0009", "0010", "0011", "0012", "0013", "0014", "0015",
        "0016",
        "0017",
        "0018",
      ]);
      expect(second.alreadyApplied).toEqual(["0001", "0002"]);
      const retained = await existing.pool.query<{ name: string }>(
        "SELECT name FROM workspaces WHERE id = $1",
        [workspaceId],
      );
      expect(retained.rows[0]?.name).toBe("Existing staging workspace");
    } finally {
      await existing.teardown();
    }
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
      expect(applied).toEqual([
        "0001", "0002", "0003", "0004", "0005", "0006",
        "0007", "0008", "0009", "0010", "0011", "0012", "0013", "0014", "0015",
        "0016",
        "0017",
        "0018",
      ]);
      expect(left.alreadyApplied.length + right.alreadyApplied.length).toBe(18);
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
        withPostgresTransaction(
          oneConnection.pool,
          { workspaceId, userId: randomUUID() },
          async (client) => {
            await client.query("SELECT pg_sleep(0.05)");
            const result = await client.query<{ workspaceId: string | null }>(
              "SELECT current_setting('app.workspace_id', true) AS \"workspaceId\"",
            );
            return result.rows[0].workspaceId;
          },
        );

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

