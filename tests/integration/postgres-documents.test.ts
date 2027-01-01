import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { withPostgresTransaction } from "@/db/postgres/pool";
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
  approveWorkspaceDocument,
  createWorkspaceManualDocument,
  listWorkspaceDocuments,
  reviewWorkspaceDocument,
  saveWorkspaceDocument,
  WorkspaceDocumentRevisionConflictError,
} from "@/modules/workspace/postgres";
import {
  createIsolatedPostgres,
  createRuntimePostgresRole,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
  type RuntimePostgresRole,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;
const PASSWORD = "Document-horse-battery-42";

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

async function seedOpportunity(pool: Pool, session: StagingSession): Promise<string> {
  const opportunityId = randomUUID();
  await withPostgresTransaction(pool, session, async (client) => {
    await client.query(
      `INSERT INTO opportunities
         (id, workspace_id, title, url, canonical_url, provider, source, type,
          description, status, stage, availability, potential_fit,
          first_seen_at, created_at, updated_at, version, legacy_record_json)
       VALUES ($1, $2, 'Senior Product Designer', $3, $3, 'test', 'test', 'career',
               'Fixture opportunity', 'open', 'new', 'unknown', false,
               now(), now(), now(), 1, '{}'::jsonb)`,
      [opportunityId, session.workspaceId, `https://example.test/jobs/${opportunityId}`],
    );
    const profile = await client.query<{ id: string }>(
      `INSERT INTO profiles (id, workspace_id, display_name, timezone, updated_at)
       VALUES ($1, $2, 'Test Person', 'UTC', now())
       ON CONFLICT (workspace_id) DO UPDATE SET updated_at = now()
       RETURNING id`,
      [randomUUID(), session.workspaceId],
    );
    await client.query(
      `INSERT INTO profile_facts
         (id, workspace_id, profile_id, type, key, value_json, source_type,
          confidence, status, confirmed_at, checked_at)
       VALUES ($1, $2, $3, 'experience', 'Current role', '"Senior product designer"',
               'manual', '1', 'confirmed', now(), now()),
              ($4, $2, $3, 'skill', 'Skills', '["Research","Prototyping"]',
               'manual', '1', 'confirmed', now(), now())
       ON CONFLICT DO NOTHING`,
      [randomUUID(), session.workspaceId, profile.rows[0]!.id, randomUUID()],
    );
  });
  return opportunityId;
}

describePg("PostgreSQL revision-specific document approval", () => {
  let isolated: IsolatedPostgres;
  let runtime: RuntimePostgresRole;
  let session: StagingSession;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    runtime = await createRuntimePostgresRole(isolated);
    session = await createVerifiedLogin(
      runtime.pool,
      `documents-${randomUUID()}@example.test`,
      "198.51.100.40",
    );
  });

  afterAll(async () => {
    await runtime.teardown();
    await isolated.teardown();
  });

  it("approves the exact revision and requires re-approval after an edit", async () => {
    const opportunityId = await seedOpportunity(runtime.pool, session);
    const created = await createWorkspaceManualDocument(runtime.pool, session, {
      documentType: "cover_letter",
      opportunityId,
    });
    expect(created?.revision).toBe(1);
    expect(created?.facts).toHaveLength(2);
    expect(created?.revisions).toHaveLength(1);

    const saved = await saveWorkspaceDocument(
      runtime.pool,
      session,
      created!.id,
      `${created!.content}\n\nA tailored second revision.`,
    );
    expect(saved?.revision).toBe(2);

    await expect(
      approveWorkspaceDocument(runtime.pool, session, created!.id, 1, "Stale review"),
    ).rejects.toBeInstanceOf(WorkspaceDocumentRevisionConflictError);

    const approved = await approveWorkspaceDocument(
      runtime.pool,
      session,
      created!.id,
      2,
      "Ready to send",
    );
    expect(approved?.revision).toBe(2);
    expect(approved?.status).toBe("approved");

    const afterEdit = await saveWorkspaceDocument(
      runtime.pool,
      session,
      created!.id,
      `${created!.content}\n\nA third revision with a new sentence.`,
    );
    expect(afterEdit?.revision).toBe(3);
    expect(afterEdit?.status).toBe("draft");

    const documents = await listWorkspaceDocuments(runtime.pool, session);
    const current = documents.find((document) => document.id === created!.id);
    expect(current?.revision).toBe(3);
    expect(current?.status).toBe("draft");
    expect(current?.revisions).toHaveLength(3);
    expect(current?.revisions.find((revision) => revision.version === 2)?.status)
      .toBe("approved");
    expect(current?.revisions.find((revision) => revision.version === 2)?.reviewNote)
      .toBe("Ready to send");
    expect(current?.revisions.find((revision) => revision.version === 3)?.status)
      .toBe("draft");
    expect(
      current?.revisions.filter((revision) => revision.version === 2),
    ).toHaveLength(1);
  });

  it("records request-changes and rejection against the reviewed revision", async () => {
    const opportunityId = await seedOpportunity(runtime.pool, session);
    const created = await createWorkspaceManualDocument(runtime.pool, session, {
      documentType: "proposal",
      opportunityId,
    });
    const saved = await saveWorkspaceDocument(
      runtime.pool,
      session,
      created!.id,
      `${created!.content}\n\nPlease strengthen the outcomes section.`,
    );
    expect(saved?.revision).toBe(2);

    const requested = await reviewWorkspaceDocument(
      runtime.pool,
      session,
      created!.id,
      2,
      "request_changes",
      "Add a measurable outcome to the second paragraph.",
    );
    expect(requested?.revision).toBe(2);
    expect(requested?.status).toBe("draft");

    const afterRequest = await saveWorkspaceDocument(
      runtime.pool,
      session,
      created!.id,
      `${created!.content}\n\nA measurable outcome was added.`,
    );
    expect(afterRequest?.revision).toBe(3);

    const rejected = await reviewWorkspaceDocument(
      runtime.pool,
      session,
      created!.id,
      3,
      "reject",
      "This does not fit the client's brief.",
    );
    expect(rejected?.status).toBe("rejected");

    const documents = await listWorkspaceDocuments(runtime.pool, session);
    const current = documents.find((document) => document.id === created!.id);
    expect(current?.status).toBe("rejected");
    expect(current?.revisions.find((revision) => revision.version === 2)?.status)
      .toBe("changes_requested");
    expect(current?.revisions.find((revision) => revision.version === 2)?.reviewNote)
      .toBe("Add a measurable outcome to the second paragraph.");
    expect(current?.revisions.find((revision) => revision.version === 3)?.status)
      .toBe("rejected");
    expect(current?.revisions.find((revision) => revision.version === 3)?.reviewNote)
      .toBe("This does not fit the client's brief.");
  });
});
