import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { withPostgresTransaction } from "@/db/postgres/pool";
import {
  bootstrapStagingOwner,
  loginWithPassword,
  resolveStagingSession,
} from "@/modules/auth/postgres";
import { createStagingProposedFactsWithClient } from "@/modules/profile/postgres";
import {
  createIsolatedPostgres,
  createRuntimePostgresRole,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
  type RuntimePostgresRole,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;
const PASSWORD = "Evidence-link-horse-battery-42";

describePg("AI-suggested facts keep their evidence source", () => {
  let isolated: IsolatedPostgres;
  let runtime: RuntimePostgresRole;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    runtime = await createRuntimePostgresRole(isolated);
  });

  afterAll(async () => {
    await runtime.teardown();
    await isolated.teardown();
  });

  it("stores the evidence item id on each proposed fact", async () => {
    const email = `evidence-link-${randomUUID()}@example.test`;
    await bootstrapStagingOwner(isolated.pool, {
      email,
      password: PASSWORD,
      workspaceName: "Evidence link test",
    });
    const login = await loginWithPassword(runtime.pool, {
      identifier: email,
      password: PASSWORD,
      clientIp: "198.51.100.71",
    });
    if (login.kind !== "ok") throw new Error("login failed");
    const session = await resolveStagingSession(runtime.pool, login.token);
    if (!session) throw new Error("session missing");

    const fileId = randomUUID();
    const itemId = randomUUID();
    const connectionId = randomUUID();
    await isolated.pool.query(
      `INSERT INTO box_connections
         (id, workspace_id, owner_user_id, provider_subject, encrypted_access_token,
          token_key_id, scopes_json, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, '', 'test', '[]'::jsonb, 'legacy', now(), now())`,
      [connectionId, session.workspaceId, session.userId, `legacy:${connectionId}`],
    );
    await isolated.pool.query(
      `INSERT INTO evidence_files
         (id, workspace_id, box_connection_id, box_file_id, box_version, folder_id,
          name, mime, size, indexed_at, status, last_seen_at, legacy_record_json)
       VALUES ($1, $2, $3, $4, '1', 'folder-1', 'Career history.txt', 'text/plain', 120,
               now(), 'indexed', now(), '{}'::jsonb)`,
      [fileId, session.workspaceId, connectionId, `box-${fileId}`],
    );
    await isolated.pool.query(
      `INSERT INTO evidence_items
         (id, workspace_id, evidence_file_id, type, text, source_location_json,
          confidence, status, content_hash, legacy_record_json)
       VALUES ($1, $2, $3, 'text', 'Led the launch of a research programme.',
               '{}'::jsonb, '1', 'indexed', $4, '{}'::jsonb)`,
      [itemId, session.workspaceId, fileId, randomUUID()],
    );

    const facts = await withPostgresTransaction(runtime.pool, session, (client) =>
      createStagingProposedFactsWithClient(
        client,
        session,
        [
          {
            type: "experience",
            key: "led_launch",
            value: "Led the launch of a research programme.",
            confidence: 0.9,
          },
        ],
        { evidenceItemId: itemId },
      ),
    );
    expect(facts).toHaveLength(1);
    expect(facts[0]?.sourceType).toBe("gemini");
    expect(facts[0]?.evidenceItemId).toBe(itemId);
    expect(facts[0]?.status).toBe("proposed");
  });
});
