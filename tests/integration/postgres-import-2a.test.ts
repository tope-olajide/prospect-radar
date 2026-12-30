import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importLegacy2A } from "@/db/postgres/import-2a";
import { resolveLegacyIdentifier } from "@/db/postgres/legacy-ids";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { hashPassword } from "@/modules/auth/password";
import { loginWithPassword } from "@/modules/auth/postgres";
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
const PASSWORD = "Legacy-owner-staging-password-82";
const AT = "2026-02-01T10:00:00.000Z";

async function mappedEntity(
  pool: Pool,
  entityType: string,
  legacyId: string,
): Promise<string> {
  const result = await pool.query<{ entity_id: string }>(
    `SELECT entity_id FROM legacy_aliases
      WHERE entity_type = $1 AND legacy_id = $2`,
    [entityType, legacyId],
  );
  return result.rows[0]?.entity_id ?? "";
}

async function targetCounts(pool: Pool) {
  const result = await pool.query<{
    workspaces: number;
    owners: number;
    profiles: number;
    profileFacts: number;
    onboardingStates: number;
    tracks: number;
  }>(`SELECT
        (SELECT count(*)::int FROM workspaces) AS workspaces,
        (SELECT count(*)::int FROM users) AS owners,
        (SELECT count(*)::int FROM profiles) AS profiles,
        (SELECT count(*)::int FROM profile_facts) AS "profileFacts",
        (SELECT count(*)::int FROM onboarding_state) AS "onboardingStates",
        (SELECT count(*)::int FROM tracks) AS tracks`);
  return result.rows[0];
}

describePg("PostgreSQL batch 2A legacy import", () => {
  let isolated: IsolatedPostgres;
  let fixture: Legacy2AFixture;

  const workspaceCollisionId = randomUUID();
  const workspacePreservedId = randomUUID();
  const workspaceAssignedId = "legacy-workspace-c";
  const ownerAId = "legacy-owner-a";
  const ownerBId = randomUUID();
  const ownerCId = "legacy-owner-c";
  const profileAId = "legacy-profile-a";
  const profileBId = randomUUID();
  const profileCId = "legacy-profile-c";
  const sharedFactId = "legacy-shared-fact";
  const factBId = "legacy-fact-b";
  const factCId = "legacy-fact-c";
  const trackAId = "legacy-track-a";
  const trackBId = randomUUID();
  const trackCId = "legacy-track-c";

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    await isolated.pool.query(
      `INSERT INTO workspaces (id, name, created_at, updated_at)
       VALUES ($1, 'Existing destination workspace', now(), now())`,
      [workspaceCollisionId],
    );

    const passwordHash = await hashPassword(PASSWORD);
    fixture = await createLegacy2AFixture();

    insertLegacyWorkspace(fixture.db, {
      id: workspaceCollisionId,
      name: "Legacy collision workspace",
      createdAt: AT,
      settings: { source: "collision" },
    });
    insertLegacyWorkspace(fixture.db, {
      id: workspacePreservedId,
      name: "Legacy preserved workspace",
      createdAt: AT,
      settings: { source: "preserved" },
    });
    insertLegacyWorkspace(fixture.db, {
      id: workspaceAssignedId,
      name: "Legacy assigned workspace",
      createdAt: AT,
    });

    insertLegacyOwner(fixture.db, {
      id: ownerAId,
      workspaceId: workspaceCollisionId,
      username: "legacy-owner-a",
      passwordHash,
      createdAt: AT,
    });
    insertLegacyOwner(fixture.db, {
      id: ownerBId,
      workspaceId: workspacePreservedId,
      username: "legacy-owner-b",
      passwordHash,
      createdAt: AT,
    });
    insertLegacyOwner(fixture.db, {
      id: ownerCId,
      workspaceId: workspaceAssignedId,
      username: "legacy-owner-c",
      passwordHash,
      createdAt: AT,
    });

    insertLegacyProfile(fixture.db, {
      id: profileAId,
      workspaceId: workspaceCollisionId,
      displayName: "Owner A",
      headline: "A headline",
      location: "Lagos",
      timezone: "Africa/Lagos",
      summary: "A summary",
      aiProcessingConsent: true,
      updatedAt: AT,
    });
    insertLegacyProfile(fixture.db, {
      id: profileBId,
      workspaceId: workspacePreservedId,
      displayName: "Owner B",
      headline: null,
      location: null,
      timezone: "Europe/London",
      summary: null,
      aiProcessingConsent: false,
      updatedAt: AT,
    });
    insertLegacyProfile(fixture.db, {
      id: profileCId,
      workspaceId: workspaceAssignedId,
      displayName: null,
      headline: "Owner C headline",
      location: null,
      timezone: "UTC",
      summary: "C summary",
      aiProcessingConsent: true,
      updatedAt: AT,
    });

    insertLegacyFact(fixture.db, {
      id: sharedFactId,
      profileId: profileAId,
      type: "skill",
      key: "Primary skill",
      value: "PostgreSQL migrations",
      sourceType: "legacy",
      evidenceItemId: "evidence-a",
      confidence: "0.8",
      status: "proposed",
      confirmedAt: null,
      checkedAt: AT,
    });
    insertLegacyFact(fixture.db, {
      id: factBId,
      profileId: profileBId,
      type: "service",
      key: "Service",
      value: ["Advisory", "Implementation"],
      sourceType: "manual",
      evidenceItemId: "evidence-b",
      confidence: "0.9",
      status: "confirmed",
      confirmedAt: AT,
      checkedAt: AT,
    });
    insertLegacyFact(fixture.db, {
      id: factCId,
      profileId: profileCId,
      type: "summary",
      key: "Summary",
      value: "C fact",
      sourceType: "manual",
      evidenceItemId: null,
      confidence: "1",
      status: "confirmed",
      confirmedAt: AT,
      checkedAt: AT,
    });

    insertLegacyOnboarding(fixture.db, {
      workspaceId: workspaceCollisionId,
      currentStep: 2,
      completedSteps: [1],
      draft: { note: "A draft" },
      updatedAt: AT,
    });
    insertLegacyOnboarding(fixture.db, {
      workspaceId: workspacePreservedId,
      currentStep: 3,
      completedSteps: [1, 2],
      draft: { note: "B draft" },
      updatedAt: AT,
    });
    insertLegacyOnboarding(fixture.db, {
      workspaceId: workspaceAssignedId,
      currentStep: 1,
      completedSteps: [],
      draft: {},
      updatedAt: AT,
    });

    insertLegacyTrack(fixture.db, {
      id: trackAId,
      profileId: profileAId,
      type: "career",
      active: true,
      preferences: { targetRoles: ["AI"] },
      scoringWeights: { skills: 2 },
      searchStrategy: { keywords: ["ai"] },
      updatedAt: AT,
    });
    insertLegacyTrack(fixture.db, {
      id: trackBId,
      profileId: profileBId,
      type: "client",
      active: false,
      preferences: { industries: ["SaaS"] },
      scoringWeights: { fit: 1 },
      searchStrategy: { exclude: ["agency"] },
      updatedAt: AT,
    });
    insertLegacyTrack(fixture.db, {
      id: trackCId,
      profileId: profileCId,
      type: "project",
      active: true,
      preferences: { stages: ["prototype"] },
      scoringWeights: { value: 3 },
      searchStrategy: { keywords: ["prototype"] },
      updatedAt: AT,
    });

    fixture.db.close();
  });

  afterAll(async () => {
    await fixture.cleanup();
    await isolated.teardown();
  });

  it("rolls back a verified dry run without leaving imported rows", async () => {
    const before = await targetCounts(isolated.pool);
    const report = await importLegacy2A(isolated.pool, {
      sourcePath: fixture.path,
      dryRun: true,
    });
    expect(report.dryRun).toBe(true);
    expect(report.verified).toBe(true);
    expect(report.counts.source).toEqual({
      workspaces: 3,
      owners: 3,
      profiles: 3,
      profileFacts: 3,
      onboardingStates: 3,
      tracks: 3,
    });
    expect(await targetCounts(isolated.pool)).toEqual(before);
  });

  it("imports, verifies and maps legacy identifiers into UUID targets", async () => {
    const report = await importLegacy2A(isolated.pool, { sourcePath: fixture.path });
    expect(report).toMatchObject({
      batch: "2A",
      dryRun: false,
      verified: true,
      passwordsVerified: true,
    });
    expect(report.identifiers.preserved).toBeGreaterThan(0);
    expect(report.identifiers.assigned).toBeGreaterThan(0);
    expect(report.identifiers.collisions).toBe(1);
    expect(report.identifiers.aliasesCreated).toBe(15);
    expect(await targetCounts(isolated.pool)).toEqual({
      workspaces: 4,
      owners: 3,
      profiles: 3,
      profileFacts: 3,
      onboardingStates: 3,
      tracks: 3,
    });

    const workspaceAliases = await isolated.pool.query<{
      legacy_id: string;
      entity_id: string;
      preserved: boolean;
    }>(
      `SELECT legacy_id, entity_id, preserved FROM legacy_aliases
        WHERE entity_type = 'workspace'`,
    );
    const byLegacy = new Map(workspaceAliases.rows.map((row) => [row.legacy_id, row]));
    const collision = byLegacy.get(workspaceCollisionId);
    expect(collision?.entity_id).not.toBe(workspaceCollisionId);
    expect(collision?.preserved).toBe(false);
    expect(byLegacy.get(workspacePreservedId)?.entity_id).toBe(workspacePreservedId);
    expect(byLegacy.get(workspacePreservedId)?.preserved).toBe(true);
    expect(byLegacy.get(workspaceAssignedId)?.entity_id).not.toBe(workspaceAssignedId);
    expect(byLegacy.get(workspaceAssignedId)?.preserved).toBe(false);

    const mappedWorkspaceA = collision?.entity_id ?? "";
    const mappedWorkspaceB = byLegacy.get(workspacePreservedId)?.entity_id ?? "";
    const mappedWorkspaceC = byLegacy.get(workspaceAssignedId)?.entity_id ?? "";

    const preservedProfile = await resolveLegacyIdentifier(
      isolated.pool,
      mappedWorkspaceB,
      "profile",
      profileBId,
    );
    expect(preservedProfile).toBe(profileBId);
    const canonicalProfile = await isolated.pool.query(
      "SELECT 1 FROM profiles WHERE id = $1 AND workspace_id = $2",
      [profileBId, mappedWorkspaceB],
    );
    expect(canonicalProfile.rowCount).toBe(1);

    const factA = await resolveLegacyIdentifier(
      isolated.pool,
      mappedWorkspaceA,
      "profile_fact",
      sharedFactId,
    );
    const factB = await resolveLegacyIdentifier(
      isolated.pool,
      mappedWorkspaceB,
      "profile_fact",
      factBId,
    );
    expect(factA).not.toBe(sharedFactId);
    expect(factB).not.toBe(factBId);
    expect(factA).not.toBe(factB);
    await isolated.pool.query(
      `INSERT INTO legacy_aliases
         (workspace_id, entity_type, legacy_id, entity_id, preserved)
       VALUES ($1, 'profile_fact', $2, $3, false)`,
      [mappedWorkspaceB, sharedFactId, factB],
    );
    await expect(
      resolveLegacyIdentifier(
        isolated.pool,
        mappedWorkspaceB,
        "profile_fact",
        sharedFactId,
      ),
    ).resolves.toBe(factB);
    await expect(
      resolveLegacyIdentifier(
        isolated.pool,
        mappedWorkspaceA,
        "profile_fact",
        sharedFactId,
      ),
    ).resolves.toBe(factA);
    await expect(
      resolveLegacyIdentifier(isolated.pool, mappedWorkspaceC, "profile_fact", sharedFactId),
    ).resolves.toBeNull();

    const factRow = await isolated.pool.query<{
      evidence_item_id: string | null;
      legacy_evidence_item_id: string | null;
    }>(
      `SELECT evidence_item_id, legacy_evidence_item_id FROM profile_facts
        WHERE id = $1 AND workspace_id = $2`,
      [factA, mappedWorkspaceA],
    );
    expect(factRow.rows[0]).toEqual({
      evidence_item_id: null,
      legacy_evidence_item_id: "evidence-a",
    });

    const assignedTrack = await resolveLegacyIdentifier(
      isolated.pool,
      mappedWorkspaceA,
      "track",
      trackAId,
    );
    expect(assignedTrack).toMatch(/^[0-9a-f-]{36}$/);

    const owner = await isolated.pool.query<{
      email: string | null;
      username: string | null;
      password_hash: string;
    }>(
      `SELECT email, username, password_hash FROM users
        WHERE username = 'legacy-owner-a'`,
    );
    expect(owner.rows[0]?.email).toBeNull();
    expect(owner.rows[0]?.username).toBe("legacy-owner-a");
    expect(owner.rows[0]?.password_hash).toMatch(/^[0-9a-f]+:[0-9a-f]+$/);

    const login = await loginWithPassword(isolated.pool, {
      identifier: "legacy-owner-a",
      password: PASSWORD,
      clientIp: "203.0.113.10",
    });
    expect(login.kind).toBe("ok");
    if (login.kind === "ok") {
      expect(login.workspaceId).toBe(mappedWorkspaceA);
    }
  });

  it("re-imports idempotently into the same target IDs", async () => {
    const before = await targetCounts(isolated.pool);
    const first = await importLegacy2A(isolated.pool, { sourcePath: fixture.path });
    const beforeAlias = await isolated.pool.query<{ entity_id: string }>(
      `SELECT entity_id FROM legacy_aliases
        WHERE entity_type = 'workspace' AND legacy_id = $1`,
      [workspacePreservedId],
    );
    const second = await importLegacy2A(isolated.pool, { sourcePath: fixture.path });
    expect(second.identifiers.aliasesCreated).toBe(0);
    expect(second.identifiers.collisions).toBe(0);
    expect(second.identifiers.preserved).toBe(first.identifiers.preserved);
    expect(second.identifiers.assigned).toBe(first.identifiers.assigned);
    expect(await targetCounts(isolated.pool)).toEqual(before);
    const afterAlias = await isolated.pool.query<{ entity_id: string }>(
      `SELECT entity_id FROM legacy_aliases
        WHERE entity_type = 'workspace' AND legacy_id = $1`,
      [workspacePreservedId],
    );
    expect(afterAlias.rows[0]?.entity_id).toBe(beforeAlias.rows[0]?.entity_id);
  });

  it("refuses to overwrite PostgreSQL changes on re-import", async () => {
    const pool = isolated.pool;
    const countsBefore = await targetCounts(pool);
    const workspaceId = await mappedEntity(pool, "workspace", workspacePreservedId);
    const ownerId = await mappedEntity(pool, "owner_credential", ownerBId);
    const profileId = await mappedEntity(pool, "profile", profileBId);
    const factId = await mappedEntity(pool, "profile_fact", factBId);
    const trackId = await mappedEntity(pool, "track", trackBId);

    const workspaceBefore = await pool.query<{ name: string }>(
      "SELECT name FROM workspaces WHERE id = $1",
      [workspaceId],
    );
    await pool.query("UPDATE workspaces SET name = 'PostgreSQL workspace edit' WHERE id = $1", [
      workspaceId,
    ]);
    await expect(
      importLegacy2A(pool, { sourcePath: fixture.path }),
    ).rejects.toThrow(/target workspace has changed/i);
    expect(
      (await pool.query<{ name: string }>("SELECT name FROM workspaces WHERE id = $1", [workspaceId]))
        .rows[0]?.name,
    ).toBe("PostgreSQL workspace edit");
    await pool.query("UPDATE workspaces SET name = $2 WHERE id = $1", [
      workspaceId,
      workspaceBefore.rows[0]?.name,
    ]);

    const ownerBefore = await pool.query<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE id = $1",
      [ownerId],
    );
    await pool.query("UPDATE users SET password_hash = 'postgres-changed-hash' WHERE id = $1", [
      ownerId,
    ]);
    await expect(
      importLegacy2A(pool, { sourcePath: fixture.path }),
    ).rejects.toThrow(/owner identity conflicts/i);
    await pool.query("UPDATE users SET password_hash = $2 WHERE id = $1", [
      ownerId,
      ownerBefore.rows[0]?.password_hash,
    ]);

    const profileBefore = await pool.query<{ headline: string | null; updated_at: Date }>(
      "SELECT headline, updated_at FROM profiles WHERE id = $1",
      [profileId],
    );
    await pool.query(
      "UPDATE profiles SET headline = 'PostgreSQL profile edit', updated_at = now() WHERE id = $1",
      [profileId],
    );
    await expect(
      importLegacy2A(pool, { sourcePath: fixture.path }),
    ).rejects.toThrow(/target profile has changed/i);
    expect(
      (
        await pool.query<{ headline: string }>(
          "SELECT headline FROM profiles WHERE id = $1",
          [profileId],
        )
      ).rows[0]?.headline,
    ).toBe("PostgreSQL profile edit");
    await pool.query("UPDATE profiles SET headline = $2, updated_at = $3 WHERE id = $1", [
      profileId,
      profileBefore.rows[0]?.headline,
      profileBefore.rows[0]?.updated_at,
    ]);

    const factBefore = await pool.query<{ value_json: unknown; checked_at: Date }>(
      "SELECT value_json, checked_at FROM profile_facts WHERE id = $1",
      [factId],
    );
    await pool.query(
      `UPDATE profile_facts
          SET value_json = '{"edited":"in-postgres"}'::jsonb, checked_at = now()
        WHERE id = $1`,
      [factId],
    );
    await expect(
      importLegacy2A(pool, { sourcePath: fixture.path }),
    ).rejects.toThrow(/target profile fact has changed/i);
    await pool.query("UPDATE profile_facts SET value_json = $2::jsonb, checked_at = $3 WHERE id = $1", [
      factId,
      JSON.stringify(factBefore.rows[0]?.value_json),
      factBefore.rows[0]?.checked_at,
    ]);

    const onboardingBefore = await pool.query<{
      current_step: number;
      updated_at: Date;
    }>("SELECT current_step, updated_at FROM onboarding_state WHERE workspace_id = $1", [
      workspaceId,
    ]);
    await pool.query(
      "UPDATE onboarding_state SET current_step = 4, updated_at = now() WHERE workspace_id = $1",
      [workspaceId],
    );
    await expect(
      importLegacy2A(pool, { sourcePath: fixture.path }),
    ).rejects.toThrow(/target onboarding state has changed/i);
    await pool.query(
      "UPDATE onboarding_state SET current_step = $2, updated_at = $3 WHERE workspace_id = $1",
      [
        workspaceId,
        onboardingBefore.rows[0]?.current_step,
        onboardingBefore.rows[0]?.updated_at,
      ],
    );

    const trackBefore = await pool.query<{ active: boolean; updated_at: Date }>(
      "SELECT active, updated_at FROM tracks WHERE id = $1",
      [trackId],
    );
    await pool.query("UPDATE tracks SET active = NOT active, updated_at = now() WHERE id = $1", [
      trackId,
    ]);
    await expect(
      importLegacy2A(pool, { sourcePath: fixture.path }),
    ).rejects.toThrow(/target track has changed/i);
    await pool.query("UPDATE tracks SET active = $2, updated_at = $3 WHERE id = $1", [
      trackId,
      trackBefore.rows[0]?.active,
      trackBefore.rows[0]?.updated_at,
    ]);

    const restored = await importLegacy2A(pool, { sourcePath: fixture.path });
    expect(restored.verified).toBe(true);
    expect(await targetCounts(pool)).toEqual(countsBefore);
  });

  it("rejects an owner identity conflict and rolls back its workspace", async () => {
    const conflictFixture = await createLegacy2AFixture();
    try {
      insertLegacyWorkspace(conflictFixture.db, {
        id: "legacy-conflict-workspace",
        name: "Conflict workspace",
        createdAt: AT,
      });
      insertLegacyOwner(conflictFixture.db, {
        id: "legacy-conflict-owner",
        workspaceId: "legacy-conflict-workspace",
        username: "legacy-owner-a",
        passwordHash: await hashPassword("Different-password-77"),
        createdAt: AT,
      });
      conflictFixture.db.close();
      const before = await targetCounts(isolated.pool);
      await expect(
        importLegacy2A(isolated.pool, { sourcePath: conflictFixture.path }),
      ).rejects.toThrow(/username conflicts with an existing account/i);
      expect(await targetCounts(isolated.pool)).toEqual(before);
    } finally {
      await conflictFixture.cleanup();
    }
  });

  it("rejects snapshots with unresolved relationships before writing", async () => {
    const invalidFixture = await createLegacy2AFixture();
    try {
      invalidFixture.db.pragma("foreign_keys = OFF");
      insertLegacyWorkspace(invalidFixture.db, {
        id: "legacy-invalid-workspace",
        name: "Invalid relationship workspace",
        createdAt: AT,
      });
      insertLegacyFact(invalidFixture.db, {
        id: "legacy-orphan-fact",
        profileId: "missing-profile",
        type: "skill",
        key: "Orphan",
        value: "Should not import",
        sourceType: "legacy",
        evidenceItemId: null,
        confidence: "1",
        status: "confirmed",
        confirmedAt: AT,
        checkedAt: AT,
      });
      invalidFixture.db.close();
      const before = await targetCounts(isolated.pool);
      await expect(
        importLegacy2A(isolated.pool, { sourcePath: invalidFixture.path }),
      ).rejects.toThrow(/unresolved relationships/i);
      expect(await targetCounts(isolated.pool)).toEqual(before);
    } finally {
      await invalidFixture.cleanup();
    }
  });
});
