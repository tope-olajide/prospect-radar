import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "@/modules/auth/password";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { importLegacy2A } from "@/db/postgres/import-2a";
import { verifyLegacyEtl } from "@/db/postgres/verify-etl";
import {
  createLegacy2AFixture,
  insertLegacyFact,
  insertLegacyOnboarding,
  insertLegacyOwner,
  insertLegacyProfile,
  insertLegacyTrack,
  insertLegacyWorkspace,
  type Legacy2AFixture,
} from "./postgres-legacy-2a-fixture";
import {
  createIsolatedPostgres,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;
const AT = "2026-02-05T08:00:00.000Z";

describePg("Slice 11 ETL verifier", () => {
  let isolated: IsolatedPostgres;
  let fixture: Legacy2AFixture;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    fixture = await createLegacy2AFixture();
    const workspaceId = randomUUID();
    const profileId = randomUUID();
    insertLegacyWorkspace(fixture.db, { id: workspaceId, name: "ETL verify workspace", createdAt: AT });
    insertLegacyOwner(fixture.db, {
      id: "etl-verify-owner",
      workspaceId,
      username: "etl-verify-owner",
      passwordHash: await hashPassword("ETL-verify-password-42"),
      createdAt: AT,
    });
    insertLegacyProfile(fixture.db, {
      id: profileId,
      workspaceId,
      displayName: "ETL Verify Owner",
      headline: "Engineer",
      location: "Lagos",
      timezone: "Africa/Lagos",
      summary: "Fixture for ETL verification.",
      aiProcessingConsent: true,
      updatedAt: AT,
    });
    insertLegacyFact(fixture.db, {
      id: "etl-verify-fact",
      profileId,
      type: "skill",
      key: "Primary skill",
      value: "PostgreSQL",
      sourceType: "legacy",
      evidenceItemId: null,
      confidence: "0.85",
      status: "proposed",
      confirmedAt: null,
      checkedAt: AT,
    });
    insertLegacyOnboarding(fixture.db, {
      workspaceId,
      currentStep: 2,
      completedSteps: [1],
      draft: {},
      updatedAt: AT,
    });
    insertLegacyTrack(fixture.db, {
      id: "etl-verify-track",
      profileId,
      type: "career",
      active: false,
      preferences: {},
      scoringWeights: {},
      searchStrategy: {},
      updatedAt: AT,
    });
    fixture.db.close();
    await importLegacy2A(isolated.pool, { sourcePath: fixture.path });
  });

  afterAll(async () => {
    await fixture.cleanup();
    await isolated.teardown();
  });

  it("re-verifies imported rows without leaving changes", async () => {
    const before = await isolated.pool.query<{ count: string }>(
      "SELECT count(*) AS count FROM workspaces",
    );
    const report = await verifyLegacyEtl(isolated.pool, { source2a: fixture.path });
    expect(report.dryRun).toBe(true);
    expect(report.verified).toBe(true);
    expect(report.batches["2A"].verified).toBe(true);
    expect(report.batches["2A"].counts.source).toEqual(report.batches["2A"].counts.target);
    expect(report.batches["2A"].counts.source.workspaces).toBe(1);
    expect(report.batches["2A"].counts.source.profileFacts).toBe(1);
    const after = await isolated.pool.query<{ count: string }>(
      "SELECT count(*) AS count FROM workspaces",
    );
    expect(after.rows[0].count).toBe(before.rows[0].count);
  });
});
