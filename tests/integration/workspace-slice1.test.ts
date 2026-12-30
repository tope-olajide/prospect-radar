import "./env-setup";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDatabase } from "@/lib/db";
import { authenticateOwner, createOwnerCredential, hashPassword } from "@/modules/auth";
import { createManualProfileFact } from "@/modules/profile";
import { createManualProfileFact as createFact } from "@/modules/profile";
import { upsertTrack } from "@/modules/tracks";
import { GET as profileGET, PATCH as profilePATCH } from "@/app/api/profile/route";
import { GET as csrfGET } from "@/app/api/auth/csrf/route";
import { POST as factDecisionPOST } from "@/app/api/profile/facts/[id]/decision/route";
import { POST as manualFactPOST } from "@/app/api/profile/facts/route";
import { PUT as trackPUT } from "@/app/api/tracks/[type]/route";
import { GET as onboardingGET, POST as onboardingPOST, PUT as onboardingPUT } from "@/app/api/onboarding/route";
import { extractProfileFacts, ProfileExtractionError } from "@/integrations/gemini";

const WORKSPACE_ID = "ws_slice1";
const OTHER_WORKSPACE_ID = "ws_other";
let sessionToken = "";
let csrfToken = "";

function withAuth(
  path: string,
  options: { method?: string; body?: unknown; csrf?: boolean; origin?: string } = {},
) {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {
    cookie: `pr_session=${sessionToken}; pr_csrf=${csrfToken}`,
    origin: options.origin ?? "http://localhost",
  };
  if (options.csrf !== false && method !== "GET") {
    headers["content-type"] = "application/json";
    headers["x-csrf-token"] = csrfToken;
  }
  return new Request(`http://localhost${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

function trackRequest(type: string, body: unknown) {
  return {
    request: withAuth(`/api/tracks/${type}`, { method: "PUT", body }),
    context: { params: Promise.resolve({ type }) },
  };
}

function onboardingStateRequest(method: "PUT" | "POST", body?: unknown) {
  return withAuth("/api/onboarding", { method, body });
}

beforeAll(async () => {
  const { sqlite } = getDatabase();
  const now = new Date().toISOString();
  sqlite
    .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
    .run(WORKSPACE_ID, "Slice One", now);
  sqlite
    .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
    .run(OTHER_WORKSPACE_ID, "Other", now);
  for (const workspaceId of [WORKSPACE_ID, OTHER_WORKSPACE_ID]) {
    sqlite
      .prepare("INSERT INTO profiles (id, workspace_id, timezone, updated_at) VALUES (?, ?, ?, ?)")
      .run(`profile_${workspaceId}`, workspaceId, "UTC", now);
  }
  const hash = await hashPassword("secret");
  createOwnerCredential(sqlite, WORKSPACE_ID, "owner", hash);
  const auth = await authenticateOwner(sqlite, "owner", "secret", "slice1-test");
  if (!auth) throw new Error("test login failed");
  sessionToken = auth.token;
  const csrfRes = await csrfGET();
  csrfToken = ((await csrfRes.json()) as { csrfToken: string }).csrfToken;
});

beforeEach(() => {
  const { sqlite } = getDatabase();
  sqlite.prepare("DELETE FROM onboarding_state WHERE workspace_id = ?").run(WORKSPACE_ID);
  sqlite.prepare("DELETE FROM tracks WHERE profile_id = ?").run(`profile_${WORKSPACE_ID}`);
  sqlite.prepare("DELETE FROM profile_facts WHERE profile_id IN (SELECT id FROM profiles WHERE workspace_id = ?)").run(WORKSPACE_ID);
  sqlite.prepare("DELETE FROM tracks WHERE profile_id = ?").run(`profile_${OTHER_WORKSPACE_ID}`);
  sqlite.prepare("DELETE FROM profile_facts WHERE profile_id = ?").run(`profile_${OTHER_WORKSPACE_ID}`);
});

describe("slice 1 protected APIs", () => {
  it("profile, mutations and onboarding reject missing sessions and CSRF", async () => {
    const noSession = new Request("http://localhost/api/profile");
    expect((await profileGET(noSession)).status).toBe(401);

    const noCsrf = withAuth("/api/onboarding", { method: "PUT", body: { currentStep: 2 }, csrf: false });
    expect((await onboardingPUT(noCsrf)).status).toBe(403);

    const wrongOrigin = withAuth("/api/onboarding", {
      method: "PUT",
      body: { currentStep: 2 },
      origin: "https://example.test",
    });
    expect((await onboardingPUT(wrongOrigin)).status).toBe(403);

    const patch = withAuth("/api/profile", {
      method: "PATCH",
      body: { headline: "Updated", expectedVersion: "stale" },
      csrf: false,
    });
    expect((await profilePATCH(patch)).status).toBe(403);
  });

  it("profile reads and fact decisions are scoped to the session workspace", async () => {
    const { sqlite } = getDatabase();
    createManualProfileFact(sqlite, OTHER_WORKSPACE_ID, {
      type: "skill",
      key: "Other workspace secret",
      value: "Hidden",
    });

    const getRes = await profileGET(withAuth("/api/profile"));
    expect(getRes.status).toBe(200);
    const data = (await getRes.json()) as { facts: { key: string }[]; profile: Record<string, unknown> };
    expect(data.facts).toHaveLength(0);
    expect(data.profile).not.toHaveProperty("workspaceId");

    const otherFact = createManualProfileFact(sqlite, OTHER_WORKSPACE_ID, {
      type: "skill",
      key: "X",
      value: "Y",
    });
    const decision = await factDecisionPOST(
      withAuth(`/api/profile/facts/${otherFact!.id}/decision`, {
        method: "POST",
        body: { decision: "confirm" },
      }),
      { params: Promise.resolve({ id: otherFact!.id }) },
    );
    expect(decision.status).toBe(404);
  });
});

describe("profile review and manual entry", () => {
  it("manual entry persists a confirmed fact with manual provenance", async () => {
    const res = await manualFactPOST(
      withAuth("/api/profile/facts", {
        method: "POST",
        body: { type: "skill", key: "Primary stack", value: "TypeScript" },
      }),
    );
    expect(res.status).toBe(201);
    const { fact } = (await res.json()) as { fact: { status: string; sourceType: string; value: unknown } };
    expect(fact.status).toBe("confirmed");
    expect(fact.sourceType).toBe("manual");
    expect(fact.value).toBe("TypeScript");

    const profileRes = await profileGET(withAuth("/api/profile"));
    const data = (await profileRes.json()) as { facts: { key: string }[] };
    expect(data.facts.map((entry) => entry.key)).toContain("Primary stack");
  });

  it("facts can be confirmed, edited and rejected", async () => {
    const { sqlite } = getDatabase();
    const fact = createFact(sqlite, WORKSPACE_ID, {
      type: "goal",
      key: "Next role",
      value: "Engineer",
    })!;

    const editRes = await factDecisionPOST(
      withAuth(`/api/profile/facts/${fact.id}/decision`, {
        method: "POST",
        body: { decision: "edit", value: "Staff Engineer" },
      }),
      { params: Promise.resolve({ id: fact.id }) },
    );
    expect(editRes.status).toBe(200);
    const edited = (await editRes.json()) as { fact: { value: string; status: string } };
    expect(edited.fact.value).toBe("Staff Engineer");
    expect(edited.fact.status).toBe("confirmed");

    const rejectRes = await factDecisionPOST(
      withAuth(`/api/profile/facts/${fact.id}/decision`, {
        method: "POST",
        body: { decision: "reject" },
      }),
      { params: Promise.resolve({ id: fact.id }) },
    );
    expect(rejectRes.status).toBe(200);
    expect(((await rejectRes.json()) as { fact: { status: string } }).fact.status).toBe("rejected");
  });

  it("model extraction requires consent, a connected operation and valid structured output", async () => {
    await expect(
      extractProfileFacts({ description: "Experienced engineer", consent: false }),
    ).rejects.toMatchObject({ code: "CONSENT_REQUIRED" });

    const connected = {
      name: "gemini",
      state: "connected" as const,
      baseUrl: "https://gateway.invalid/gemini",
      allowedOperations: ["generate"],
    };
    let sentPrompt = "";
    const validTransport = {
      async generate(_connector: unknown, request: { prompt: string }) {
        sentPrompt = request.prompt;
        return {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      facts: [{ type: "skill", key: "Stack", value: "TypeScript", confidence: 0.9 }],
                    }),
                  },
                ],
              },
            },
          ],
        };
      },
    };

    const facts = await extractProfileFacts({
      description: "Experienced engineer, reach me at person@example.com or +1 555 123 4567 and https://example.com",
      consent: true,
      model: "test-model",
      transport: validTransport,
      discover: async () => connected,
    });
    expect(facts).toHaveLength(1);
    expect(facts[0].value).toBe("TypeScript");
    expect(sentPrompt).not.toContain("person@example.com");
    expect(sentPrompt).not.toContain("123 4567");
    expect(sentPrompt).not.toContain("https://example.com");

    let attempts = 0;
    await expect(
      extractProfileFacts({
        description: "Experienced engineer",
        consent: true,
        model: "test-model",
        discover: async () => connected,
        transport: {
          async generate() {
            attempts += 1;
            return { candidates: [{ content: { parts: [{ text: "{bad" }] } }] };
          },
        },
      }),
    ).rejects.toMatchObject({ code: "MODEL_OUTPUT_INVALID" });
    expect(attempts).toBe(2);

    await expect(
      extractProfileFacts({
        description: "Experienced engineer",
        consent: true,
        model: "test-model",
        transport: null,
        discover: async () => connected,
      }),
    ).rejects.toBeInstanceOf(ProfileExtractionError);

    await expect(
      extractProfileFacts({
        description: "Experienced engineer",
        consent: true,
        model: "test-model",
        discover: async () => connected,
        transport: {
          async generate() {
            return {
              candidates: [{ content: { parts: [{ text: "not json" }] } }],
            };
          },
        },
      }),
    ).rejects.toMatchObject({ code: "MODEL_OUTPUT_INVALID" });
  });
});

describe("track preferences", () => {
  it("stores separate active tracks and pausing preserves their settings", async () => {
    const career = trackRequest("career", {
      active: true,
      activationConfirmed: true,
      preferences: { targetRoles: ["Staff Engineer"], location: "Remote", workMode: "remote" },
    });
    expect((await trackPUT(career.request, career.context)).status).toBe(200);

    const client = trackRequest("client", {
      active: true,
      activationConfirmed: true,
      preferences: { targetIndustries: ["Fintech"], customerTypes: ["SaaS"] },
    });
    expect((await trackPUT(client.request, client.context)).status).toBe(200);

    let profile = (await (await profileGET(withAuth("/api/profile"))).json()) as {
      tracks: { type: string; active: boolean; preferences: Record<string, unknown> }[];
    };
    expect(profile.tracks.filter((track) => track.active)).toHaveLength(2);

    const paused = trackRequest("career", {
      active: false,
      activationConfirmed: false,
      preferences: { targetRoles: ["Staff Engineer"], location: "Remote", workMode: "remote" },
    });
    expect((await trackPUT(paused.request, paused.context)).status).toBe(200);
    profile = (await (await profileGET(withAuth("/api/profile"))).json()) as typeof profile;
    const careerTrack = profile.tracks.find((track) => track.type === "career");
    expect(careerTrack?.active).toBe(false);
    expect(careerTrack?.preferences.targetRoles).toEqual(["Staff Engineer"]);
  });

  it("requires activation confirmation and validates track-specific preferences", async () => {
    const unconfirmed = trackRequest("career", {
      active: true,
      preferences: { targetRoles: ["Staff Engineer"] },
    });
    const res = await trackPUT(unconfirmed.request, unconfirmed.context);
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("CONFIRMATION_REQUIRED");

    const invalid = trackRequest("career", {
      active: false,
      preferences: { notACareerField: true },
    });
    expect((await trackPUT(invalid.request, invalid.context)).status).toBe(422);

    const zeroWeights = trackRequest("career", {
      active: false,
      preferences: { targetRoles: ["Staff Engineer"] },
      scoringWeights: { skillFit: 0, goalFit: 0 },
    });
    const weightRes = await trackPUT(zeroWeights.request, zeroWeights.context);
    expect(weightRes.status).toBe(422);
    expect(((await weightRes.json()) as { error: { code: string } }).error.code).toBe("INVALID_WEIGHTS");
  });
});

describe("resumable onboarding", () => {
  it("persists and restores step, completed steps and draft", async () => {
    const save = await onboardingPUT(
      onboardingStateRequest("PUT", {
        currentStep: 3,
        completedSteps: [1, 2],
        draft: { description: "I build developer tools", descriptionConsent: true },
      }),
    );
    expect(save.status).toBe(200);
    const saved = (await save.json()) as {
      state: { currentStep: number; completedSteps: number[]; draft: Record<string, unknown> };
    };
    expect(saved.state.currentStep).toBe(3);
    expect(saved.state.completedSteps).toEqual([1, 2]);

    const restored = await onboardingGET(withAuth("/api/onboarding"));
    const data = (await restored.json()) as { state: { currentStep: number; completedSteps: number[]; draft: Record<string, unknown> } };
    expect(data.state.currentStep).toBe(3);
    expect(data.state.completedSteps).toEqual([1, 2]);
    expect(data.state.draft.description).toBe("I build developer tools");
  });

  it("finishing requires a confirmed fact and an active track", async () => {
    expect((await onboardingPOST(onboardingStateRequest("POST", {}))).status).toBe(422);

    const { sqlite } = getDatabase();
    createManualProfileFact(sqlite, WORKSPACE_ID, {
      type: "summary",
      key: "Summary",
      value: "Engineer",
    });
    upsertTrack(sqlite, {
      profileId: `profile_${WORKSPACE_ID}`,
      type: "career",
      active: true,
      preferences: {},
      activationConfirmed: true,
    });

    const finish = await onboardingPOST(onboardingStateRequest("POST", {}));
    expect(finish.status).toBe(200);
    const data = (await finish.json()) as { state: { completedSteps: number[]; currentStep: number } };
    expect(data.state.completedSteps).toContain(4);
  });
});
