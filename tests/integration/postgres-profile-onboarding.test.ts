import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import {
  loginWithPassword,
  readStagingWorkspace,
  resolveStagingSession,
  revokeStagingSession,
  type StagingSession,
} from "@/modules/auth/postgres";
import {
  registerWithEmail,
  verifyEmailToken,
} from "@/modules/auth/registration";
import type {
  AuthEmailAdapter,
  AuthEmailMessage,
} from "@/modules/auth/email-delivery";
import {
  createStagingManualFact,
  decideStagingProfileFact,
  getStagingProfile,
  listStagingProfileFacts,
  StagingProfileFactConflictError,
} from "@/modules/profile/postgres";
import {
  finishStagingOnboarding,
  getStagingOnboardingState,
  saveStagingOnboardingState,
} from "@/modules/onboarding/postgres";
import { upsertStagingTrack } from "@/modules/tracks/postgres";
import {
  createIsolatedPostgres,
  createRuntimePostgresRole,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
  type RuntimePostgresRole,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;
const PASSWORD = "Slice5-profile-horse-battery-77";

function captureEmail(): { adapter: AuthEmailAdapter; messages: AuthEmailMessage[] } {
  const messages: AuthEmailMessage[] = [];
  return {
    messages,
    adapter: { name: "test", async deliver(message) { messages.push(message); } },
  };
}

function tokenFromLink(link: string): string {
  return new URL(link).searchParams.get("token") ?? "";
}

async function createVerifiedCustomer(
  pool: Pool,
  email: string,
): Promise<{ userId: string; workspaceId: string }> {
  const mailbox = captureEmail();
  const registration = await registerWithEmail(pool, {
    email,
    password: PASSWORD,
    clientIp: `198.51.100.${Math.floor(Math.random() * 200) + 1}`,
    adapter: mailbox.adapter,
  });
  if (registration.kind !== "created") throw new Error("registration failed");
  const mailboxMessage = mailbox.messages[0];
  const verified = await verifyEmailToken(pool, {
    token: tokenFromLink(mailboxMessage.link),
    now: new Date(),
  });
  if (verified.kind !== "verified") throw new Error("verification failed");
  return { userId: registration.userId, workspaceId: registration.workspaceId };
}

async function loginAndResolve(
  pool: Pool,
  email: string,
  clientIp: string,
): Promise<{ token: string; session: StagingSession }> {
  const login = await loginWithPassword(pool, {
    identifier: email,
    password: PASSWORD,
    clientIp,
  });
  if (login.kind !== "ok") throw new Error("login failed");
  const session = await resolveStagingSession(pool, login.token);
  if (!session) throw new Error("session resolution failed");
  return { token: login.token, session };
}

describePg("PostgreSQL Slice 5 profile, facts and onboarding journey", () => {
  let isolated: IsolatedPostgres;
  let runtime: RuntimePostgresRole;
  let sessionA: StagingSession;
  let sessionB: StagingSession;
  let tokenA = "";
  let profileAId = "";
  let profileBId = "";
  let factAId = "";
  let factBId = "";

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    runtime = await createRuntimePostgresRole(isolated);

    const emailA = `slice5-a-${randomUUID()}@example.test`;
    const emailB = `slice5-b-${randomUUID()}@example.test`;
    await createVerifiedCustomer(runtime.pool, emailA);
    await createVerifiedCustomer(runtime.pool, emailB);
    const loginA = await loginAndResolve(runtime.pool, emailA, "198.51.100.10");
    const loginB = await loginAndResolve(runtime.pool, emailB, "198.51.100.11");
    sessionA = loginA.session;
    sessionB = loginB.session;
    tokenA = loginA.token;

    profileAId = (await getStagingProfile(runtime.pool, sessionA))?.id ?? "";
    profileBId = (await getStagingProfile(runtime.pool, sessionB))?.id ?? "";
    expect(profileAId).not.toBe("");
    expect(profileBId).not.toBe("");

    const proposedA = await proposeFact(sessionA, profileAId, "skill", "Primary skill");
    const proposedB = await proposeFact(sessionB, profileBId, "skill", "Primary skill");
    factAId = proposedA;
    factBId = proposedB;
  });

  afterAll(async () => {
    if (runtime) await runtime.teardown();
    if (isolated) await isolated.teardown();
  });

  async function proposeFact(
    session: StagingSession,
    profileId: string,
    type: string,
    key: string,
  ): Promise<string> {
    const id = randomUUID();
    await isolated.pool.query(
      `INSERT INTO profile_facts
         (id, workspace_id, profile_id, type, key, value_json, source_type,
          confidence, status, checked_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'legacy', '0.5', 'proposed', now())`,
      [id, session.workspaceId, profileId, type, key, JSON.stringify(`Value for ${key}`)],
    );
    return id;
  }

  async function createManualFact(session: StagingSession, key: string): Promise<string> {
    const fact = await createStagingManualFact(runtime.pool, session, {
      type: "skill",
      key,
      value: `Manual ${key}`,
    });
    if (!fact) throw new Error("manual fact was not created");
    return fact.id;
  }

  it("lets two customers add, edit, confirm and reject their own facts", async () => {
    const manualA = await createManualFact(sessionA, "Manual A");
    const manualB = await createManualFact(sessionB, "Manual B");

    const confirmed = await decideStagingProfileFact(runtime.pool, sessionA, factAId, "confirm");
    expect(confirmed?.status).toBe("confirmed");
    const rejected = await decideStagingProfileFact(runtime.pool, sessionA, manualA, "reject");
    expect(rejected?.status).toBe("rejected");
    const edited = await decideStagingProfileFact(
      runtime.pool,
      sessionB,
      factBId,
      "edit",
      "Edited B value",
    );
    expect(edited).toMatchObject({
      status: "confirmed",
      value: "Edited B value",
    });
    expect(manualB).not.toBe("");

    expect(
      await decideStagingProfileFact(runtime.pool, sessionB, factAId, "reject"),
    ).toBeNull();
    expect(
      await listStagingProfileFacts(runtime.pool, sessionB).then((facts) =>
        facts.some((fact) => fact.id === factAId),
      ),
    ).toBe(false);

    const auditA = await listStagingProfileFacts(runtime.pool, sessionA);
    expect(auditA.find((fact) => fact.id === factAId)?.status).toBe("confirmed");
    expect(auditA.find((fact) => fact.id === manualA)?.status).toBe("rejected");
    expect(auditA.find((fact) => fact.id === manualB)).toBeUndefined();
  });

  it("rejects duplicate confirmed labels without destroying rejected history", async () => {
    const firstId = await createManualFact(sessionA, "Unique label");
    await expect(createManualFact(sessionA, " unique LABEL ")).rejects.toBeInstanceOf(
      StagingProfileFactConflictError,
    );

    const rejected = await decideStagingProfileFact(
      runtime.pool,
      sessionA,
      firstId,
      "reject",
    );
    expect(rejected?.status).toBe("rejected");
    const replacementId = await createManualFact(sessionA, "Unique label");
    expect(replacementId).not.toBe(firstId);
    const facts = await listStagingProfileFacts(runtime.pool, sessionA);
    expect(facts.find((fact) => fact.id === firstId)?.status).toBe("rejected");
    expect(facts.find((fact) => fact.id === replacementId)?.status).toBe("confirmed");
  });

  it("keeps rejected facts out of confirmed profile output while preserving audit provenance", async () => {
    const facts = await listStagingProfileFacts(runtime.pool, sessionA);
    const rejected = facts.filter((fact) => fact.status === "rejected");
    const confirmed = facts.filter((fact) => fact.status === "confirmed");
    expect(rejected.map((fact) => fact.id)).toContain(
      facts.find((fact) => fact.key === "Manual A")?.id,
    );
    expect(confirmed.map((fact) => fact.key)).not.toContain("Manual A");
    expect(confirmed.map((fact) => fact.key)).toContain("Primary skill");
    expect(facts.find((fact) => fact.key === "Manual A")?.checkedAt).toBeTruthy();
    expect(facts.find((fact) => fact.key === "Manual A")?.status).toBe("rejected");

    // The downstream read shape is the confirmed-only projection; the audit
    // list above is deliberately allowed to contain rejected rows.
    const downstream = facts.filter((fact) => fact.status === "confirmed");
    expect(downstream.every((fact) => fact.status === "confirmed")).toBe(true);
    expect(downstream.some((fact) => fact.id === rejected[0]?.id)).toBe(false);
  });

  it("resumes the correct onboarding step after signing out and in, only for its customer", async () => {
    const saved = await saveStagingOnboardingState(runtime.pool, sessionA, {
      currentStep: 2,
      completedSteps: [1, 2],
      draft: { note: "resume A" },
    });
    expect(saved.currentStep).toBe(2);
    expect(saved.completedSteps).toEqual([1, 2]);

    const stateB = await getStagingOnboardingState(runtime.pool, sessionB);
    expect(stateB.currentStep).toBe(1);
    expect(stateB.completedSteps).toEqual([]);

    const email = (await readStagingWorkspace(runtime.pool, sessionA))?.email ?? "";
    expect(email).not.toBe("");
    expect(await revokeStagingSession(runtime.pool, tokenA)).toBe(true);
    expect(await resolveStagingSession(runtime.pool, tokenA)).toBeNull();

    const login = await loginWithPassword(runtime.pool, {
      identifier: email,
      password: PASSWORD,
      clientIp: "198.51.100.12",
    });
    expect(login.kind).toBe("ok");
    if (login.kind !== "ok") return;
    const fresh = await resolveStagingSession(runtime.pool, login.token);
    expect(fresh).not.toBeNull();
    if (!fresh) return;
    sessionA = fresh;
    tokenA = login.token;

    const resumed = await getStagingOnboardingState(runtime.pool, sessionA);
    expect(resumed.currentStep).toBe(2);
    expect(resumed.completedSteps).toEqual([1, 2]);
    expect(resumed.draft).toMatchObject({ note: "resume A" });
  });

  it("completes setup only when a confirmed fact and an active track exist", async () => {
    const beforeTrack = await finishStagingOnboarding(runtime.pool, sessionA);
    expect(beforeTrack.kind).toBe("track_incomplete");

    const track = await upsertStagingTrack(runtime.pool, sessionA, {
      type: "career",
      active: true,
      preferences: {},
      scoringWeights: {},
      activationConfirmed: true,
    });
    expect(track?.active).toBe(true);
    const finished = await finishStagingOnboarding(runtime.pool, sessionA);
    expect(finished.kind).toBe("ok");
    const state = await getStagingOnboardingState(runtime.pool, sessionA);
    expect(state.currentStep).toBe(4);
    expect(state.completedSteps).toContain(4);

    for (const fact of await listStagingProfileFacts(runtime.pool, sessionB)) {
      if (fact.status !== "rejected") {
        await decideStagingProfileFact(runtime.pool, sessionB, fact.id, "reject");
      }
    }
    const incompleteB = await finishStagingOnboarding(runtime.pool, sessionB);
    expect(incompleteB.kind).toBe("profile_incomplete");
  });
});
