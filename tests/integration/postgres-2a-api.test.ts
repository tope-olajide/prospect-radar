import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importLegacy2A } from "@/db/postgres/import-2a";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { closePostgresStagingPool } from "@/db/postgres/pool";
import { GET as profileGET, PATCH as profilePATCH } from "@/app/api/stage/profile/route";
import { POST as factPOST } from "@/app/api/stage/profile/facts/route";
import { POST as decisionPOST } from "@/app/api/stage/profile/facts/[id]/decision/route";
import {
  GET as onboardingGET,
  POST as onboardingFinishPOST,
  PUT as onboardingPUT,
} from "@/app/api/stage/onboarding/route";
import { PUT as trackPUT } from "@/app/api/stage/tracks/[type]/route";
import { hashPassword } from "@/modules/auth/password";
import {
  STAGE_CSRF_COOKIE,
  STAGE_SESSION_COOKIE,
  loginWithPassword,
} from "@/modules/auth/postgres";
import type { StagingProfileDto, StagingProfileFactDto } from "@/modules/profile/postgres";
import type { StagingTrackDto } from "@/modules/tracks/postgres";
import type { StagingOnboardingState } from "@/modules/onboarding/postgres";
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
const PASSWORD = "Stage-2A-shared-password-991";
const CSRF = "stage-2a-test-csrf-token";
const AT = "2026-02-02T09:30:00.000Z";
const LEGACY_FACT_A = "legacy-fact-a";
const LEGACY_FACT_B = "legacy-fact-b";

describePg("PostgreSQL staging batch 2A APIs", () => {
  let isolated: IsolatedPostgres;
  let fixture: Legacy2AFixture;
  let sessionA = "";
  let sessionB = "";
  let profileAId = "";
  let profileBId = "";

  function request(
    path: string,
    options: {
      method?: string;
      body?: unknown;
      sessionToken?: string;
      csrf?: boolean;
    } = {},
  ) {
    const headers: Record<string, string> = { origin: "http://localhost" };
    const cookies: string[] = [];
    if (options.sessionToken) cookies.push(`${STAGE_SESSION_COOKIE}=${options.sessionToken}`);
    if (options.csrf) {
      cookies.push(`${STAGE_CSRF_COOKIE}=${CSRF}`);
      headers["x-csrf-token"] = CSRF;
    }
    if (cookies.length > 0) headers.cookie = cookies.join("; ");
    if (options.body !== undefined) headers["content-type"] = "application/json";
    return new Request(`http://localhost${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  }

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    process.env.POSTGRES_STAGING_ENABLED = "true";
    process.env.POSTGRES_STAGING_DATABASE_URL = TEST_DATABASE_URL;
    process.env.POSTGRES_STAGING_TEST_SCHEMA = isolated.schema;

    const workspaceA = randomUUID();
    const workspaceB = "legacy-workspace-b";
    const ownerA = "legacy-owner-a";
    const ownerB = randomUUID();
    const profileA = "legacy-profile-a";
    const profileB = randomUUID();
    const trackA = "legacy-track-a";
    const trackB = randomUUID();
    const passwordHash = await hashPassword(PASSWORD);
    fixture = await createLegacy2AFixture();

    insertLegacyWorkspace(fixture.db, {
      id: workspaceA,
      name: "Staging API owner A",
      createdAt: AT,
      settings: { source: "api" },
    });
    insertLegacyWorkspace(fixture.db, {
      id: workspaceB,
      name: "Staging API owner B",
      createdAt: AT,
    });
    insertLegacyOwner(fixture.db, {
      id: ownerA,
      workspaceId: workspaceA,
      username: "stage-owner-a",
      passwordHash,
      createdAt: AT,
    });
    insertLegacyOwner(fixture.db, {
      id: ownerB,
      workspaceId: workspaceB,
      username: "stage-owner-b",
      passwordHash,
      createdAt: AT,
    });
    insertLegacyProfile(fixture.db, {
      id: profileA,
      workspaceId: workspaceA,
      displayName: "API Owner A",
      headline: "A headline",
      location: "Lagos",
      timezone: "Africa/Lagos",
      summary: "A summary",
      aiProcessingConsent: true,
      updatedAt: AT,
    });
    insertLegacyProfile(fixture.db, {
      id: profileB,
      workspaceId: workspaceB,
      displayName: "API Owner B",
      headline: null,
      location: null,
      timezone: "Europe/London",
      summary: null,
      aiProcessingConsent: false,
      updatedAt: AT,
    });
    insertLegacyFact(fixture.db, {
      id: LEGACY_FACT_A,
      profileId: profileA,
      type: "skill",
      key: "Primary skill",
      value: "Legacy skill",
      sourceType: "legacy",
      evidenceItemId: "legacy-evidence-a",
      confidence: "0.8",
      status: "proposed",
      confirmedAt: null,
      checkedAt: AT,
    });
    insertLegacyFact(fixture.db, {
      id: LEGACY_FACT_B,
      profileId: profileB,
      type: "summary",
      key: "Owner B fact",
      value: "B only",
      sourceType: "manual",
      evidenceItemId: null,
      confidence: "1",
      status: "confirmed",
      confirmedAt: AT,
      checkedAt: AT,
    });
    insertLegacyOnboarding(fixture.db, {
      workspaceId: workspaceA,
      currentStep: 2,
      completedSteps: [1],
      draft: { note: "A onboarding" },
      updatedAt: AT,
    });
    insertLegacyOnboarding(fixture.db, {
      workspaceId: workspaceB,
      currentStep: 1,
      completedSteps: [],
      draft: {},
      updatedAt: AT,
    });
    insertLegacyTrack(fixture.db, {
      id: trackA,
      profileId: profileA,
      type: "career",
      active: false,
      preferences: { targetRoles: ["Engineer"] },
      scoringWeights: { skills: 2 },
      searchStrategy: { keywords: ["postgres"] },
      updatedAt: AT,
    });
    insertLegacyTrack(fixture.db, {
      id: trackB,
      profileId: profileB,
      type: "career",
      active: true,
      preferences: { targetRoles: ["Designer"] },
      scoringWeights: { skills: 1 },
      searchStrategy: {},
      updatedAt: AT,
    });
    fixture.db.close();

    const imported = await importLegacy2A(isolated.pool, { sourcePath: fixture.path });
    expect(imported.verified).toBe(true);
    const mappedProfileA = await isolated.pool.query<{ id: string }>(
      "SELECT id FROM profiles WHERE display_name = 'API Owner A'",
    );
    profileAId = mappedProfileA.rows[0]?.id ?? "";
    expect(profileAId).not.toBe(profileA);
    profileBId = profileB;

    const loginA = await loginWithPassword(isolated.pool, {
      identifier: "stage-owner-a",
      password: PASSWORD,
      clientIp: "203.0.113.20",
    });
    const loginB = await loginWithPassword(isolated.pool, {
      identifier: "stage-owner-b",
      password: PASSWORD,
      clientIp: "203.0.113.21",
    });
    if (loginA.kind !== "ok" || loginB.kind !== "ok") {
      throw new Error("Batch 2A staging owners could not log in");
    }
    sessionA = loginA.token;
    sessionB = loginB.token;
  });

  afterAll(async () => {
    delete process.env.POSTGRES_STAGING_ENABLED;
    delete process.env.POSTGRES_STAGING_DATABASE_URL;
    delete process.env.POSTGRES_STAGING_TEST_SCHEMA;
    await closePostgresStagingPool();
    await fixture.cleanup();
    await isolated.teardown();
  });

  it("requires sessions and CSRF and keeps records tenant-scoped", async () => {
    const unauthorized = await profileGET(request("/api/stage/profile"));
    expect(unauthorized.status).toBe(401);

    const missingCsrf = await profilePATCH(
      request("/api/stage/profile", {
        method: "PATCH",
        sessionToken: sessionA,
        body: {},
        csrf: false,
      }),
    );
    expect(missingCsrf.status).toBe(403);

    const profileB = await profileGET(
      request("/api/stage/profile", { sessionToken: sessionB }),
    );
    expect(profileB.status).toBe(200);
    const profileBData = (await profileB.json()) as { profile: StagingProfileDto };
    expect(profileBData.profile.id).toBe(profileBId);

    const crossTenantDecision = await decisionPOST(
      request(`/api/stage/profile/facts/${LEGACY_FACT_B}/decision`, {
        method: "POST",
        sessionToken: sessionA,
        csrf: true,
        body: { decision: "confirm" },
      }),
      { params: Promise.resolve({ id: LEGACY_FACT_B }) },
    );
    expect(crossTenantDecision.status).toBe(404);
  });

  it("reviews profile, facts, onboarding and tracks through the staged APIs", async () => {
    const initialResponse = await profileGET(
      request("/api/stage/profile", { sessionToken: sessionA }),
    );
    expect(initialResponse.status).toBe(200);
    const initial = (await initialResponse.json()) as {
      profile: StagingProfileDto;
      facts: StagingProfileFactDto[];
      tracks: StagingTrackDto[];
    };
    expect(initial.profile.id).toBe(profileAId);
    expect(initial.facts[0]?.legacyEvidenceItemId).toBe("legacy-evidence-a");
    expect(initial.facts[0]?.evidenceItemId).toBeNull();
    expect(initial.tracks[0]?.active).toBe(false);

    const profileUpdate = await profilePATCH(
      request("/api/stage/profile", {
        method: "PATCH",
        sessionToken: sessionA,
        csrf: true,
        body: {
          displayName: "Updated API Owner A",
          headline: "Updated headline",
          location: "Abuja",
          timezone: "Africa/Lagos",
          summary: "Updated summary",
          aiProcessingConsent: false,
          expectedVersion: initial.profile.updatedAt,
        },
      }),
    );
    expect(profileUpdate.status).toBe(200);
    const updated = (await profileUpdate.json()) as { profile: StagingProfileDto };
    expect(updated.profile.displayName).toBe("Updated API Owner A");
    expect(updated.profile.aiProcessingConsent).toBe(false);
    expect(updated.profile.updatedAt).not.toBe(initial.profile.updatedAt);

    const staleUpdate = await profilePATCH(
      request("/api/stage/profile", {
        method: "PATCH",
        sessionToken: sessionA,
        csrf: true,
        body: { displayName: "Stale write", expectedVersion: initial.profile.updatedAt },
      }),
    );
    expect(staleUpdate.status).toBe(409);

    const manualFact = await factPOST(
      request("/api/stage/profile/facts", {
        method: "POST",
        sessionToken: sessionA,
        csrf: true,
        body: { type: "goal", key: "Next role", value: "Platform engineering" },
      }),
    );
    expect(manualFact.status).toBe(201);
    const manual = (await manualFact.json()) as { fact: StagingProfileFactDto };
    expect(manual.fact).toMatchObject({
      sourceType: "manual",
      evidenceItemId: null,
      confidence: 1,
      status: "confirmed",
    });

    const confirmByLegacyAlias = await decisionPOST(
      request(`/api/stage/profile/facts/${LEGACY_FACT_A}/decision`, {
        method: "POST",
        sessionToken: sessionA,
        csrf: true,
        body: { decision: "confirm" },
      }),
      { params: Promise.resolve({ id: LEGACY_FACT_A }) },
    );
    expect(confirmByLegacyAlias.status).toBe(200);
    const confirmed = (await confirmByLegacyAlias.json()) as {
      fact: StagingProfileFactDto;
    };
    expect(confirmed.fact.id).not.toBe(LEGACY_FACT_A);
    expect(confirmed.fact.status).toBe("confirmed");

    const editFact = await decisionPOST(
      request(`/api/stage/profile/facts/${confirmed.fact.id}/decision`, {
        method: "POST",
        sessionToken: sessionA,
        csrf: true,
        body: { decision: "edit", value: "Edited skill" },
      }),
      { params: Promise.resolve({ id: confirmed.fact.id }) },
    );
    expect(editFact.status).toBe(200);
    const edited = (await editFact.json()) as { fact: StagingProfileFactDto };
    expect(edited.fact.value).toBe("Edited skill");
    expect(edited.fact.status).toBe("confirmed");

    const onboarding = await onboardingGET(
      request("/api/stage/onboarding", { sessionToken: sessionA }),
    );
    expect(onboarding.status).toBe(200);
    const onboardingData = (await onboarding.json()) as { state: StagingOnboardingState };
    expect(onboardingData.state).toMatchObject({ currentStep: 2, completedSteps: [1] });

    const finishWithoutTrack = await onboardingFinishPOST(
      request("/api/stage/onboarding", {
        method: "POST",
        sessionToken: sessionA,
        csrf: true,
      }),
    );
    expect(finishWithoutTrack.status).toBe(422);
    expect((await finishWithoutTrack.json()) as { error: string }).toMatchObject({
      error: /activate at least one track/i,
    });

    const progress = await onboardingPUT(
      request("/api/stage/onboarding", {
        method: "PUT",
        sessionToken: sessionA,
        csrf: true,
        body: { currentStep: 3, completedSteps: [1, 2] },
      }),
    );
    expect(progress.status).toBe(200);
    expect((await progress.json()) as { state: StagingOnboardingState }).toMatchObject({
      state: { currentStep: 3, completedSteps: [1, 2] },
    });

    const unconfirmedActivation = await trackPUT(
      request("/api/stage/tracks/career", {
        method: "PUT",
        sessionToken: sessionA,
        csrf: true,
        body: {
          active: true,
          activationConfirmed: false,
          preferences: { targetRoles: ["Platform Engineer"] },
        },
      }),
      { params: Promise.resolve({ type: "career" }) },
    );
    expect(unconfirmedActivation.status).toBe(422);

    const savedTrack = await trackPUT(
      request("/api/stage/tracks/career", {
        method: "PUT",
        sessionToken: sessionA,
        csrf: true,
        body: {
          active: true,
          activationConfirmed: true,
          preferences: {
            targetRoles: ["Platform Engineer"],
            location: "Remote",
            workMode: "remote",
            exclusions: ["unpaid"],
          },
        },
      }),
      { params: Promise.resolve({ type: "career" }) },
    );
    expect(savedTrack.status).toBe(200);
    const saved = (await savedTrack.json()) as { track: StagingTrackDto };
    expect(saved.track.active).toBe(true);
    expect(saved.track.preferences).toMatchObject({ targetRoles: ["Platform Engineer"] });
    expect(saved.track.scoringWeights).toEqual({ skills: 2 });
    expect(saved.track.searchStrategy).toEqual({ keywords: ["postgres"] });

    const finished = await onboardingFinishPOST(
      request("/api/stage/onboarding", {
        method: "POST",
        sessionToken: sessionA,
        csrf: true,
      }),
    );
    expect(finished.status).toBe(200);
    const finishedState = (await finished.json()) as { state: StagingOnboardingState };
    expect(finishedState.state.currentStep).toBe(4);
    expect(finishedState.state.completedSteps).toEqual([1, 2, 3, 4]);
  });
});
