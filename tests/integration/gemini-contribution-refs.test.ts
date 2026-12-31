import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { closePostgresStagingPool } from "@/db/postgres/pool";

import {
  bootstrapStagingOwner,
  loginWithPassword,
  resolveStagingSession,
} from "@/modules/auth/postgres";
import { syncProviderContributionRefs } from "@/modules/gemini/contributions";
import { getGeminiLedgerTotals, recordGeminiConsent } from "@/modules/gemini/postgres";
import {
  createIsolatedPostgres,
  createRuntimePostgresRole,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
  type RuntimePostgresRole,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;
const PASSWORD = "Slice8-contribution-horse-battery-92";

async function createOwner(bootstrapPool: Pool, runtimePool: Pool, label: string) {
  const email = `gemini-contribution-${label}-${randomUUID()}@example.test`;
  await bootstrapStagingOwner(bootstrapPool, {
    email,
    password: PASSWORD,
    workspaceName: `Gemini contribution ${label}`,
  });
  const login = await loginWithPassword(runtimePool, {
    identifier: email,
    password: PASSWORD,
    clientIp: "203.0.113.92",
  });
  if (login.kind !== "ok") throw new Error("Could not log in contribution fixture");
  const session = await resolveStagingSession(runtimePool, login.token);
  if (!session) throw new Error("Could not resolve contribution session");
  return session;
}

describePg("PostgreSQL Slice 8 provider contribution mapping", () => {
  let isolated: IsolatedPostgres;
  let runtime: RuntimePostgresRole;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    runtime = await createRuntimePostgresRole(isolated);
    process.env.POSTGRES_STAGING_ENABLED = "true";
    process.env.POSTGRES_STAGING_DATABASE_URL = runtime.connectionString;
    process.env.POSTGRES_STAGING_TEST_SCHEMA = isolated.schema;
  });

  afterAll(async () => {
    delete process.env.POSTGRES_STAGING_ENABLED;
    delete process.env.POSTGRES_STAGING_DATABASE_URL;
    delete process.env.POSTGRES_STAGING_TEST_SCHEMA;
    await closePostgresStagingPool();
    if (runtime) await runtime.teardown();
    if (isolated) await isolated.teardown();
  });

  it("resolves only in-workspace aliases, preserves legacy refs, and tolerates unresolved values", async () => {
    const a = await createOwner(isolated.pool, runtime.pool, "a");
    const b = await createOwner(isolated.pool, runtime.pool, "b");
    const opA = randomUUID();
    const opAlias = randomUUID();
    const legacyOp = `legacy-op-${randomUUID()}`;
    const lateLegacy = `late-legacy-${randomUUID()}`;
    const sharedLegacy = `shared-legacy-${randomUUID()}`;
    const opB = randomUUID();
    const obsA = randomUUID();
    const obsAlias = randomUUID();
    const legacyObs = `legacy-obs-${randomUUID()}`;
    const missingOp = `missing-op-${randomUUID()}`;
    const missingObs = `missing-obs-${randomUUID()}`;
    const contributionId = randomUUID();

    await isolated.pool.query(
      `INSERT INTO opportunities
         (id, workspace_id, title, url, source, type, status, created_at, updated_at, legacy_record_json)
       VALUES ($1, $2, 'A direct', 'https://example.test/a', 'fixture', 'job', 'new', now(), now(), '{}'::jsonb),
              ($3, $2, 'A alias', 'https://example.test/alias', 'fixture', 'job', 'new', now(), now(), '{}'::jsonb),
              ($4, $5, 'B workspace', 'https://example.test/b', 'fixture', 'job', 'new', now(), now(), '{}'::jsonb)`,
      [opA, a.workspaceId, opAlias, opB, b.workspaceId],
    );
    await isolated.pool.query(
      `INSERT INTO source_observations
         (id, workspace_id, opportunity_id, provider, source_url, canonical_url, excerpt, observed_at, legacy_record_json)
       VALUES ($1, $2, $3, 'fixture', 'https://example.test/obs', 'https://example.test/obs', 'direct', now(), '{}'::jsonb),
              ($4, $2, $3, 'fixture', 'https://example.test/obs-alias', 'https://example.test/obs-alias', 'alias', now(), '{}'::jsonb)`,
      [obsA, a.workspaceId, opA, obsAlias],
    );
    await isolated.pool.query(
      `INSERT INTO legacy_aliases (workspace_id, entity_type, legacy_id, entity_id)
       VALUES ($1, 'opportunity', $2, $3),
              ($1, 'source_observation', $4, $5),
              ($6, 'opportunity', $2, $7)`,
      [
        a.workspaceId,
        legacyOp,
        opAlias,
        legacyObs,
        obsAlias,
        b.workspaceId,
        opB,
      ],
    );
    await isolated.pool.query(
      `INSERT INTO legacy_aliases (workspace_id, entity_type, legacy_id, entity_id)
       VALUES ($1, 'opportunity', $2, $3)`,
      [b.workspaceId, sharedLegacy, opB],
    );
    await isolated.pool.query(
      `INSERT INTO provider_contributions
         (id, workspace_id, provider, operation, decision, reason, opportunity_ids_json,
          observation_ids_json, created_at, updated_at, legacy_record_json)
       VALUES ($1, $2, 'fixture', 'discover', 'allow', 'fixture',
               $3::jsonb, $4::jsonb, now(), now(), '{}'::jsonb)`,
      [
        contributionId,
        a.workspaceId,
        JSON.stringify([opA, legacyOp, missingOp, sharedLegacy, opB]),
        JSON.stringify([obsA, legacyObs, missingObs]),
      ],
    );

    const first = await syncProviderContributionRefs(
      isolated.pool,
      a,
      contributionId,
    );
    expect(first).toHaveLength(8);
    const byValue = new Map(first.map((item) => [item.legacyValue, item]));
    expect(byValue.get(opA)?.resolution).toBe("already_mapped");
    expect(byValue.get(legacyOp)?.resolution).toBe("resolved");
    expect(byValue.get(legacyOp)?.resolvedOpportunityId).toBe(opAlias);
    expect(byValue.get(missingOp)?.resolution).toBe("unresolved");
    expect(byValue.get(sharedLegacy)?.resolution).toBe("unresolved");
    expect(byValue.get(opB)?.resolution).toBe("unresolved");
    expect(byValue.get(obsA)?.resolution).toBe("already_mapped");
    expect(byValue.get(legacyObs)?.resolution).toBe("resolved");
    expect(byValue.get(legacyObs)?.resolvedObservationId).toBe(obsAlias);
    expect(byValue.get(missingObs)?.resolution).toBe("unresolved");

    const preserved = await isolated.pool.query<{
      opportunity_ids_json: string[];
      observation_ids_json: string[];
    }>(
      `SELECT opportunity_ids_json, observation_ids_json
         FROM provider_contributions
        WHERE workspace_id = $1 AND id = $2`,
      [a.workspaceId, contributionId],
    );
    expect(preserved.rows[0]?.opportunity_ids_json).toEqual([
      opA,
      legacyOp,
      missingOp,
      sharedLegacy,
      opB,
    ]);
    expect(preserved.rows[0]?.observation_ids_json).toEqual([
      obsA,
      legacyObs,
      missingObs,
    ]);

    await isolated.pool.query(
      `INSERT INTO legacy_aliases (workspace_id, entity_type, legacy_id, entity_id)
       VALUES ($1, 'opportunity', $2, $3)`,
      [a.workspaceId, lateLegacy, opAlias],
    );
    await isolated.pool.query(
      `UPDATE provider_contributions
          SET opportunity_ids_json = $3::jsonb
        WHERE workspace_id = $1 AND id = $2`,
      [
        a.workspaceId,
        contributionId,
        JSON.stringify([opA, legacyOp, lateLegacy, missingOp, sharedLegacy, opB]),
      ],
    );
    const second = await syncProviderContributionRefs(
      isolated.pool,
      a,
      contributionId,
    );
    expect(second).toHaveLength(9);
    expect(second.find((item) => item.legacyValue === lateLegacy)?.resolution).toBe(
      "resolved",
    );
    expect(second.find((item) => item.legacyValue === legacyOp)?.resolution).toBe(
      "resolved",
    );
    expect(second.find((item) => item.legacyValue === sharedLegacy)?.resolution).toBe(
      "unresolved",
    );
    const rowCount = await isolated.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM provider_contribution_refs
        WHERE workspace_id = $1 AND contribution_id = $2`,
      [a.workspaceId, contributionId],
    );
    expect(Number(rowCount.rows[0]?.count)).toBe(9);
  });

  it("does not disclose another tenant's usage through the ledger helper", async () => {
    const a = await createOwner(isolated.pool, runtime.pool, "usage-a");
    const b = await createOwner(isolated.pool, runtime.pool, "usage-b");
    expect(
      await getGeminiLedgerTotals(runtime.pool, b),
    ).toEqual([]);
    expect(await getGeminiLedgerTotals(runtime.pool, a)).toEqual([]);
    await recordGeminiConsent(runtime.pool, a, "grant", "gemini-profile-v1");
  });
});
