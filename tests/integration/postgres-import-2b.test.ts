import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importLegacy2A } from "@/db/postgres/import-2a";
import { importLegacy2B } from "@/db/postgres/import-2b";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import type { Legacy2AFixture } from "./postgres-legacy-2a-fixture";
import {
  insertLegacyFact,
  insertLegacyOnboarding,
  insertLegacyOwner,
  insertLegacyProfile,
  insertLegacyTrack,
  insertLegacyWorkspace,
} from "./postgres-legacy-2a-fixture";
import {
  createLegacy2BFixture,
  insertLegacy2BSeed,
} from "./postgres-legacy-2b-fixture";
import {
  createIsolatedPostgres,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;

const EVIDENCE_ITEM_ID = "legacy-2b-evidence-item";
const EXPECTED_COUNTS: Record<string, number> = {
  evidence_files: 1,
  evidence_items: 1,
  fact_evidence: 1,
  review_flags: 1,
  opportunities: 1,
  opportunity_tracks: 1,
  source_observations: 1,
  business_signals: 1,
  provider_contributions: 1,
  generated_documents: 1,
  generated_document_facts: 1,
  packets: 2,
  document_revisions: 1,
  provider_policies: 1,
  provider_cache: 1,
  connector_readiness: 1,
  usage_ledger: 1,
  jobs: 1,
  runs: 1,
  run_jobs: 1,
  run_steps: 1,
  outbox: 1,
  worker_leases: 1,
};

async function createSourceFixture(): Promise<Legacy2AFixture> {
  const fixture = await createLegacy2BFixture();
  const workspaceId = randomUUID();
  const profileId = "legacy-2b-profile";
  const factId = "legacy-2b-fact";
  const trackId = "legacy-2b-track";

  insertLegacyWorkspace(fixture.db, {
    id: workspaceId,
    name: "Synthetic batch 2B workspace",
    createdAt: "2026-02-02T09:00:00.000Z",
    settings: { seed: "postgres-2b" },
  });
  insertLegacyOwner(fixture.db, {
    id: "legacy-2b-owner",
    workspaceId,
    username: "legacy-2b-owner",
    passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$c3ludGhldGljLXNhbHQ$not-a-real-hash-for-import",
    createdAt: "2026-02-02T09:00:00.000Z",
  });
  insertLegacyProfile(fixture.db, {
    id: profileId,
    workspaceId,
    displayName: "Synthetic 2B Owner",
    headline: "PostgreSQL migration tester",
    location: "Lagos",
    timezone: "Africa/Lagos",
    summary: "Synthetic profile for batch 2B import tests.",
    aiProcessingConsent: true,
    updatedAt: "2026-02-02T09:00:00.000Z",
  });
  insertLegacyFact(fixture.db, {
    id: factId,
    profileId,
    type: "skill",
    key: "Primary skill",
    value: "PostgreSQL",
    sourceType: "legacy",
    evidenceItemId: EVIDENCE_ITEM_ID,
    confidence: "0.9",
    status: "confirmed",
    confirmedAt: "2026-02-02T09:00:00.000Z",
    checkedAt: "2026-02-02T09:00:00.000Z",
  });
  insertLegacyOnboarding(fixture.db, {
    workspaceId,
    currentStep: 2,
    completedSteps: [1],
    draft: { fixture: "2b" },
    updatedAt: "2026-02-02T09:00:00.000Z",
  });
  insertLegacyTrack(fixture.db, {
    id: trackId,
    profileId,
    type: "career",
    active: true,
    preferences: { targetRoles: ["Platform Engineer"] },
    scoringWeights: { skillFit: 2 },
    searchStrategy: { keywords: ["postgres"] },
    updatedAt: "2026-02-02T09:00:00.000Z",
  });
  insertLegacy2BSeed(fixture.db, {
    workspaceId,
    profileId,
    factId,
    trackId,
    evidenceItemId: EVIDENCE_ITEM_ID,
  });
  return fixture;
}

async function mappedEntity(pool: Pool, entityType: string, legacyId: string): Promise<string> {
  const result = await pool.query<{ entity_id: string }>(
    `SELECT entity_id FROM legacy_aliases
      WHERE entity_type = $1 AND legacy_id = $2`,
    [entityType, legacyId],
  );
  return result.rows[0]?.entity_id ?? "";
}

describePg("PostgreSQL batch 2B legacy import", () => {
  let isolated: IsolatedPostgres;
  let fixture: Legacy2AFixture;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    fixture = await createSourceFixture();
    await importLegacy2A(isolated.pool, { sourcePath: fixture.path });
  });

  afterAll(async () => {
    await isolated.teardown();
    await fixture.cleanup();
  });

  it("imports all 23 tables and links the accepted 2A fact to imported evidence", async () => {
    const report = await importLegacy2B(isolated.pool, { sourcePath: fixture.path });

    expect(report.batch).toBe("2B");
    expect(report.verified).toBe(true);
    expect(report.dryRun).toBe(false);
    expect(report.counts.source).toEqual(EXPECTED_COUNTS);
    expect(report.counts.target).toEqual(EXPECTED_COUNTS);
    expect(Object.keys(report.digests)).toHaveLength(23);
    for (const digest of Object.values(report.digests)) {
      expect(digest).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(report.identifiers.assigned).toBe(17);
    expect(report.identifiers.preserved).toBe(0);
    expect(report.identifiers.aliasesCreated).toBe(17);
    expect(report.identifiers.collisions).toBe(0);
    expect(report.evidenceLinks).toEqual({ linked: 1, alreadyLinked: 0, unresolved: 0 });

    const evidenceItemId = await mappedEntity(
      isolated.pool,
      "evidence_item",
      EVIDENCE_ITEM_ID,
    );
    const linked = await isolated.pool.query<{ evidence_item_id: string | null }>(
      `SELECT pf.evidence_item_id
         FROM profile_facts pf
        WHERE pf.legacy_evidence_item_id = $1`,
      [EVIDENCE_ITEM_ID],
    );
    expect(linked.rows).toHaveLength(1);
    expect(linked.rows[0].evidence_item_id).toBe(evidenceItemId);

    const rootPacketId = await mappedEntity(
      isolated.pool,
      "packet",
      "legacy-2b-packet-root",
    );
    const childPacket = await isolated.pool.query<{ created_from_packet_id: string | null }>(
      `SELECT created_from_packet_id
         FROM packets
        WHERE legacy_record_json->>'id' = 'legacy-2b-packet-child'`,
    );
    expect(childPacket.rows[0].created_from_packet_id).toBe(rootPacketId);

    const runStep = await isolated.pool.query(
      `SELECT 1 FROM run_steps
        WHERE legacy_record_json->>'run_id' = 'legacy-2b-run'
          AND legacy_record_json->>'step_key' = 'collect'`,
    );
    expect(runStep.rowCount).toBe(1);

    const mappedOpportunityId = await mappedEntity(
      isolated.pool,
      "opportunity",
      "legacy-2b-opportunity",
    );
    const mappedObservationId = await mappedEntity(
      isolated.pool,
      "source_observation",
      "legacy-2b-observation",
    );
    const contributionRefs = await isolated.pool.query<{
      ref_type: string;
      legacy_value: string;
      resolution: string;
      resolved_opportunity_id: string | null;
      resolved_observation_id: string | null;
      preserved_legacy_json: { legacyValue?: string };
    }>(
      `SELECT ref_type, legacy_value, resolution, resolved_opportunity_id,
              resolved_observation_id, preserved_legacy_json
         FROM provider_contribution_refs
        WHERE workspace_id = (
          SELECT workspace_id FROM provider_contributions LIMIT 1
        )
        ORDER BY ref_type, legacy_value`,
    );
    expect(contributionRefs.rows).toEqual([
      {
        ref_type: "observation",
        legacy_value: "legacy-2b-observation",
        resolution: "resolved",
        resolved_opportunity_id: null,
        resolved_observation_id: mappedObservationId,
        preserved_legacy_json: { legacyValue: "legacy-2b-observation" },
      },
      {
        ref_type: "opportunity",
        legacy_value: "legacy-2b-opportunity",
        resolution: "resolved",
        resolved_opportunity_id: mappedOpportunityId,
        resolved_observation_id: null,
        preserved_legacy_json: { legacyValue: "legacy-2b-opportunity" },
      },
    ]);

    const legacyConnection = await isolated.pool.query<{
      status: string;
      token_key_id: string;
      encrypted_access_token: string;
    }>(
      `SELECT c.status, c.token_key_id, c.encrypted_access_token
         FROM evidence_files ef
         JOIN box_connections c
           ON c.workspace_id = ef.workspace_id AND c.id = ef.box_connection_id`,
    );
    expect(legacyConnection.rows).toEqual([
      { status: "legacy", token_key_id: "legacy", encrypted_access_token: "" },
    ]);
  });

  it("is idempotent when the same snapshot is imported again", async () => {
    const firstAgain = await importLegacy2B(isolated.pool, { sourcePath: fixture.path });
    expect(firstAgain.counts.source).toEqual(EXPECTED_COUNTS);
    expect(firstAgain.identifiers.aliasesCreated).toBe(0);
    expect(firstAgain.evidenceLinks).toEqual({ linked: 0, alreadyLinked: 1, unresolved: 0 });

    const secondAgain = await importLegacy2B(isolated.pool, { sourcePath: fixture.path });
    expect(secondAgain.counts.target).toEqual(EXPECTED_COUNTS);
    expect(secondAgain.identifiers.aliasesCreated).toBe(0);
  });
});

describePg("PostgreSQL batch 2B concurrent import", () => {
  let isolated: IsolatedPostgres;
  let fixture: Legacy2AFixture;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    fixture = await createSourceFixture();
    await importLegacy2A(isolated.pool, { sourcePath: fixture.path });
  });

  afterAll(async () => {
    await isolated.teardown();
    await fixture.cleanup();
  });

  it("serializes simultaneous imports without losing or duplicating rows", async () => {
    const reports = await Promise.all([
      importLegacy2B(isolated.pool, { sourcePath: fixture.path }),
      importLegacy2B(isolated.pool, { sourcePath: fixture.path }),
    ]);

    expect(reports.every((report) => report.verified)).toBe(true);
    expect(reports.map((report) => report.identifiers.aliasesCreated).sort()).toEqual([
      0, 17,
    ]);

    for (const [table, expected] of Object.entries(EXPECTED_COUNTS)) {
      const result = await isolated.pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM ${table}`,
      );
      expect(result.rows[0].count, table).toBe(expected);
    }
  });
});

describePg("PostgreSQL batch 2B import dry run", () => {
  let isolated: IsolatedPostgres;
  let fixture: Legacy2AFixture;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    fixture = await createSourceFixture();
    await importLegacy2A(isolated.pool, { sourcePath: fixture.path });
  });

  afterAll(async () => {
    await isolated.teardown();
    await fixture.cleanup();
  });

  it("verifies a full import and rolls it back", async () => {
    const report = await importLegacy2B(isolated.pool, {
      sourcePath: fixture.path,
      dryRun: true,
    });
    expect(report.dryRun).toBe(true);
    expect(report.verified).toBe(true);
    expect(report.counts.source).toEqual(EXPECTED_COUNTS);
    expect(report.counts.target).toEqual(EXPECTED_COUNTS);

    const remaining = await isolated.pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM evidence_files`,
    );
    expect(remaining.rows[0].count).toBe(0);
  });
});

describePg("PostgreSQL batch 2B source drift guard", () => {
  let isolated: IsolatedPostgres;
  let fixture: Legacy2AFixture;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    fixture = await createSourceFixture();
    await importLegacy2A(isolated.pool, { sourcePath: fixture.path });
    await importLegacy2B(isolated.pool, { sourcePath: fixture.path });
  });

  afterAll(async () => {
    await isolated.teardown();
    await fixture.cleanup();
  });

  it("refuses to overwrite a source record that changed after import", async () => {
    fixture.db
      .prepare(
        `UPDATE review_flags SET reason = 'Changed after import'
          WHERE id = 'legacy-2b-review-flag'`,
      )
      .run();
    await expect(
      importLegacy2B(isolated.pool, { sourcePath: fixture.path }),
    ).rejects.toThrow(/refusing to overwrite/);
  });
});
