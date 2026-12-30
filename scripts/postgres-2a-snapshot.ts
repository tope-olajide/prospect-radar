import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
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

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index < 0) return undefined;
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(`${name} requires a value`);
  }
  return value;
}

async function main() {
  if (process.argv.includes("--help")) {
    console.log(
      "Usage: npm run postgres:snapshot-2a-e2e -- --path <new-synthetic-sqlite-file>",
    );
    return;
  }

  const output = argument("--path")?.trim();
  if (!output) throw new Error("Provide --path for the synthetic 2A snapshot");
  const destination = path.resolve(output);
  if (existsSync(destination)) {
    throw new Error("The output snapshot already exists; choose a new path");
  }
  mkdirSync(path.dirname(destination), { recursive: true });

  const fixture = await createLegacy2AFixture();
  try {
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
    copyFileSync(fixture.path, destination);
    console.log(
      JSON.stringify({
        created: true,
        snapshot: destination,
        username: USERNAME,
        password: PASSWORD,
        note: "Synthetic source only. Import with the migration role after authorization.",
      }),
    );
  } finally {
    await fixture.cleanup();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
