import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { importLegacy2A } from "@/db/postgres/import-2a";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { createPostgresPool } from "@/db/postgres/pool";
import { hashPassword } from "@/modules/auth/password";
import {
  createLegacy2AFixture,
  insertLegacyFact,
  insertLegacyOnboarding,
  insertLegacyOwner,
  insertLegacyProfile,
  insertLegacyTrack,
  insertLegacyWorkspace,
} from "../tests/integration/postgres-legacy-2a-fixture";

const USERNAME = "legacy-e2e-owner";
const PASSWORD = "Legacy-E2E-staging-password-42";
const AT = "2026-02-03T08:00:00.000Z";
const cleanupOnly = process.argv.includes("--cleanup");

async function main() {
  if (process.env.POSTGRES_STAGING_ENABLED !== "true") {
    throw new Error("Set POSTGRES_STAGING_ENABLED=true for the staging E2E setup");
  }
  const databaseUrl = process.env.POSTGRES_STAGING_DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("Set POSTGRES_STAGING_DATABASE_URL for the staging E2E setup");
  }
  const parsed = new URL(databaseUrl);
  if (!["127.0.0.1", "localhost", "::1"].includes(parsed.hostname)) {
    throw new Error("The staging E2E setup only accepts a disposable local database");
  }
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!/^pr_e2e_[a-z0-9_]+$/.test(databaseName)) {
    throw new Error("The staging E2E database name must start with pr_e2e_");
  }

  const admin = new Pool({ connectionString: databaseUrl, max: 2 });
  try {
    if (cleanupOnly) {
      await admin.query("DROP SCHEMA IF EXISTS public CASCADE");
      await admin.query("CREATE SCHEMA public");
      console.log(`Reset staging E2E database ${databaseName}.`);
      return;
    }

    await admin.query("DROP SCHEMA IF EXISTS public CASCADE");
    await admin.query("CREATE SCHEMA public");
    const pool = createPostgresPool({ connectionString: databaseUrl, max: 4 });
    const fixture = await createLegacy2AFixture();
    try {
      await runPostgresMigrations(pool);
      const workspaceId = randomUUID();
      const profileId = randomUUID();
      insertLegacyWorkspace(fixture.db, {
        id: workspaceId,
        name: "Legacy E2E workspace",
        createdAt: AT,
        settings: { source: "e2e" },
      });
      insertLegacyOwner(fixture.db, {
        id: "legacy-e2e-owner-credential",
        workspaceId,
        username: USERNAME,
        passwordHash: await hashPassword(PASSWORD),
        createdAt: AT,
      });
      insertLegacyProfile(fixture.db, {
        id: profileId,
        workspaceId,
        displayName: "Legacy E2E Owner",
        headline: "Platform engineer",
        location: "Lagos",
        timezone: "Africa/Lagos",
        summary: "Imported profile for the batch 2A browser journey.",
        aiProcessingConsent: true,
        updatedAt: AT,
      });
      insertLegacyFact(fixture.db, {
        id: "legacy-e2e-fact",
        profileId,
        type: "skill",
        key: "Primary skill",
        value: "PostgreSQL",
        sourceType: "legacy",
        evidenceItemId: "legacy-e2e-evidence",
        confidence: "0.85",
        status: "proposed",
        confirmedAt: null,
        checkedAt: AT,
      });
      insertLegacyOnboarding(fixture.db, {
        workspaceId,
        currentStep: 2,
        completedSteps: [1],
        draft: { note: "Imported E2E draft" },
        updatedAt: AT,
      });
      insertLegacyTrack(fixture.db, {
        id: "legacy-e2e-track",
        profileId,
        type: "career",
        active: false,
        preferences: { targetRoles: ["Platform Engineer"] },
        scoringWeights: { skillFit: 2 },
        searchStrategy: { keywords: ["postgres"] },
        updatedAt: AT,
      });
      fixture.db.close();
      const report = await importLegacy2A(pool, { sourcePath: fixture.path });
      if (!report.verified) throw new Error("The staging E2E 2A import was not verified");
      console.log(
        JSON.stringify({
          seeded: true,
          database: databaseName,
          username: USERNAME,
          password: PASSWORD,
          counts: report.counts,
          identifiers: report.identifiers,
          digests: report.digests,
          passwordsVerified: report.passwordsVerified,
        }),
      );
    } finally {
      await pool.end();
      await fixture.cleanup();
    }
  } finally {
    await admin.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
