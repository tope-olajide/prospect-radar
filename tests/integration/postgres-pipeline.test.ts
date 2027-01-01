import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import {
  closePostgresStagingPool,
  withPostgresTransaction,
} from "@/db/postgres/pool";
import {
  loginWithPassword,
  resolveStagingSession,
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
  dismissOpportunity,
  getPipelineRecordDetail,
  listPipelineRecords,
  saveOpportunityToPipeline,
  updatePipelineRecord,
} from "@/modules/pipeline/postgres";
import {
  createIsolatedPostgres,
  createRuntimePostgresRole,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
  type RuntimePostgresRole,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;
const PASSWORD = "Pipeline-horse-battery-42";

function captureEmail(): { adapter: AuthEmailAdapter; messages: AuthEmailMessage[] } {
  const messages: AuthEmailMessage[] = [];
  return {
    messages,
    adapter: { name: "test", async deliver(message) { messages.push(message); } },
  };
}

async function createVerifiedLogin(
  pool: Pool,
  email: string,
  clientIp: string,
): Promise<StagingSession> {
  const mailbox = captureEmail();
  const registration = await registerWithEmail(pool, {
    email,
    password: PASSWORD,
    clientIp,
    adapter: mailbox.adapter,
  });
  if (registration.kind !== "created") throw new Error("registration failed");
  const message = mailbox.messages[0];
  const verified = await verifyEmailToken(pool, {
    token: new URL(message.link).searchParams.get("token") ?? "",
    now: new Date(),
  });
  if (verified.kind !== "verified") throw new Error("verification failed");
  const login = await loginWithPassword(pool, {
    identifier: email,
    password: PASSWORD,
    clientIp,
  });
  if (login.kind !== "ok") throw new Error("login failed");
  const session = await resolveStagingSession(pool, login.token);
  if (!session) throw new Error("session resolution failed");
  return session;
}

async function insertOpportunity(
  pool: Pool,
  session: StagingSession,
  input: { type: string; title: string; url: string },
): Promise<string> {
  const id = randomUUID();
  await withPostgresTransaction(pool, session, async (client) => {
    await client.query(
      `INSERT INTO opportunities
         (id, workspace_id, title, url, canonical_url, provider, source, type,
          description, status, stage, availability, potential_fit,
          first_seen_at, created_at, updated_at, version, legacy_record_json)
       VALUES ($1, $2, $3, $4, $4, 'test', 'test', $5, 'Fixture opportunity',
               'open', 'new', 'unknown', false, now(), now(), now(), 1, '{}'::jsonb)`,
      [id, session.workspaceId, input.title, input.url, input.type],
    );
  });
  return id;
}

describePg("PostgreSQL connected pursuit pipeline", () => {
  let isolated: IsolatedPostgres;
  let runtime: RuntimePostgresRole;
  let sessionA: StagingSession;
  let sessionB: StagingSession;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    runtime = await createRuntimePostgresRole(isolated);
    sessionA = await createVerifiedLogin(
      runtime.pool,
      `pipeline-a-${randomUUID()}@example.test`,
      "198.51.100.30",
    );
    sessionB = await createVerifiedLogin(
      runtime.pool,
      `pipeline-b-${randomUUID()}@example.test`,
      "198.51.100.31",
    );
    process.env.POSTGRES_STAGING_DATABASE_URL = runtime.connectionString;
    process.env.POSTGRES_STAGING_TEST_SCHEMA = isolated.schema;
  });

  afterAll(async () => {
    delete process.env.POSTGRES_STAGING_DATABASE_URL;
    delete process.env.POSTGRES_STAGING_TEST_SCHEMA;
    await closePostgresStagingPool();
    await runtime.teardown();
    await isolated.teardown();
  });

  it("saves once, keeps notes, validates stages and records history", async () => {
    const careerId = await insertOpportunity(runtime.pool, sessionA, {
      type: "career",
      title: "Platform Engineer",
      url: `https://example.test/jobs/${randomUUID()}`,
    });
    const saved = await saveOpportunityToPipeline(runtime.pool, sessionA, careerId);
    expect(saved?.created).toBe(true);
    expect(saved?.record.trackType).toBe("career");
    expect(saved?.record.stage).toBe("saved");

    const again = await saveOpportunityToPipeline(runtime.pool, sessionA, careerId);
    expect(again?.created).toBe(false);
    expect(again?.record.id).toBe(saved?.record.id);
    expect(await listPipelineRecords(runtime.pool, sessionA)).toHaveLength(1);

    await expect(
      updatePipelineRecord(runtime.pool, sessionA, careerId, { stage: "proposal" }),
    ).rejects.toThrow("not part of this opportunity's workflow");

    const moved = await updatePipelineRecord(runtime.pool, sessionA, careerId, {
      stage: "preparing",
      notes: "Spoke with the hiring manager about the platform team.",
      nextAction: "Tailor the CV",
      nextActionDueAt: "2027-01-05T10:00:00.000Z",
    });
    expect(moved?.stage).toBe("preparing");
    expect(moved?.notes).toContain("hiring manager");
    expect(moved?.nextAction).toBe("Tailor the CV");
    expect(moved?.nextActionDueAt).toBe("2027-01-05T10:00:00.000Z");

    const detail = await getPipelineRecordDetail(runtime.pool, sessionA, careerId);
    expect(detail?.events.map((event) => event.toStage)).toEqual([
      "preparing",
      "saved",
    ]);
    const savedEvent = detail?.events.find((event) => event.toStage === "saved");
    expect(savedEvent?.fromStage).toBeNull();
  });

  it("uses a different stage vocabulary for client and project pursuits", async () => {
    const clientId = await insertOpportunity(runtime.pool, sessionA, {
      type: "client",
      title: "Retail group needs a data partner",
      url: `https://example.test/clients/${randomUUID()}`,
    });
    await saveOpportunityToPipeline(runtime.pool, sessionA, clientId);
    await expect(
      updatePipelineRecord(runtime.pool, sessionA, clientId, { stage: "applied" }),
    ).rejects.toThrow("not part of this opportunity's workflow");
    const contacted = await updatePipelineRecord(runtime.pool, sessionA, clientId, {
      stage: "contacted",
    });
    expect(contacted?.trackType).toBe("client");
    expect(contacted?.stage).toBe("contacted");

    const projectId = await insertOpportunity(runtime.pool, sessionA, {
      type: "project",
      title: "Six-week integration project",
      url: `https://example.test/projects/${randomUUID()}`,
    });
    await saveOpportunityToPipeline(runtime.pool, sessionA, projectId);
    const proposed = await updatePipelineRecord(runtime.pool, sessionA, projectId, {
      stage: "proposal",
    });
    expect(proposed?.trackType).toBe("project");
    expect(proposed?.stage).toBe("proposal");
  });

  it("keeps another workspace out of the pursuit and records dismissal", async () => {
    const opportunityId = await insertOpportunity(runtime.pool, sessionA, {
      type: "project",
      title: "Private client engagement",
      url: `https://example.test/private/${randomUUID()}`,
    });
    await saveOpportunityToPipeline(runtime.pool, sessionA, opportunityId);

    expect(
      await saveOpportunityToPipeline(runtime.pool, sessionB, opportunityId),
    ).toBeNull();
    expect(await updatePipelineRecord(runtime.pool, sessionB, opportunityId, {
      stage: "won",
    })).toBeNull();
    expect(await getPipelineRecordDetail(runtime.pool, sessionB, opportunityId)).toBeNull();
    expect(await listPipelineRecords(runtime.pool, sessionB)).toHaveLength(0);

    const dismissed = await dismissOpportunity(runtime.pool, sessionA, opportunityId);
    expect(dismissed).toBe(true);
    const record = await getPipelineRecordDetail(runtime.pool, sessionA, opportunityId);
    expect(record?.record.stage).toBe("withdrawn");
    expect(record?.events[0]?.note).toBe("Dismissed from Radar");
    const opportunity = await withPostgresTransaction(runtime.pool, sessionA, (client) =>
      client.query<{ status: string }>(
        "SELECT status FROM opportunities WHERE workspace_id = $1 AND id = $2",
        [sessionA.workspaceId, opportunityId],
      ),
    );
    expect(opportunity.rows[0]?.status).toBe("dismissed");
  });
});
