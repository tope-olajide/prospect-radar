import { randomBytes, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { withPostgresTransaction } from "@/db/postgres/pool";
import {
  bootstrapStagingOwner,
  loginWithPassword,
  resolveStagingSession,
  type StagingSession,
} from "@/modules/auth/postgres";
import { BoxOAuthProviderDouble } from "@/integrations/box/oauth-test-double";
import { BoxOAuthError } from "@/integrations/box/oauth";
import {
  beginStagingBoxConnect,
  listStagingBoxEvidence,
  completeStagingBoxConnect,
  importStagingBoxFiles,
  listStagingBoxConnections,
  listStagingBoxFolder,
  rotateStagingBoxTokenKeys,
  selectStagingBoxFolder,
} from "@/modules/box/postgres";
import { decryptIntegrationSecret } from "@/modules/security/token-keyring";
import {
  createIsolatedPostgres,
  createRuntimePostgresRole,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
  type RuntimePostgresRole,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;
const PASSWORD = "Slice7-oauth-horse-battery-90";
const KEYS = {
  old: randomBytes(32).toString("base64"),
  active: randomBytes(32).toString("base64"),
};

function providerWithFixtures(): BoxOAuthProviderDouble {
  const provider = new BoxOAuthProviderDouble();
  provider.addAccount({
    id: "box-a",
    email: "owner-a@box.test",
    name: "Box A",
  });
  provider.addAccount({
    id: "box-b",
    email: "owner-b@box.test",
    name: "Box B",
  });
  for (const [accountId, folderId, fileId] of [
    ["box-a", "a-root", "a-file"],
    ["box-b", "b-root", "b-file"],
  ] as const) {
    provider.addFolder({
      id: folderId,
      accountId,
      name: `${accountId} approved`,
      parentId: null,
    });
    provider.addFile({
      id: fileId,
      accountId,
      name: `${accountId}.txt`,
      parentId: folderId,
      size: 20,
      mime: "text/plain",
      versionId: "v1",
      modifiedAt: "2026-12-30T00:00:00.000Z",
      content: Buffer.from(`${accountId} private text`),
    });
  }
  provider.addFolder({
    id: "a-outside",
    accountId: "box-a",
    name: "Outside approved scope",
    parentId: null,
  });
  provider.addFile({
    id: "a-outside-file",
    accountId: "box-a",
    name: "outside.txt",
    parentId: "a-outside",
    size: 20,
    mime: "text/plain",
    versionId: "v1",
    modifiedAt: "2026-12-30T00:00:00.000Z",
    content: Buffer.from("outside allowed folder"),
  });
  return provider;
}

async function createVerifiedOwner(
  runtimePool: Pool,
  bootstrapPool: Pool,
  email: string,
  ip: string,
): Promise<StagingSession> {
  await bootstrapStagingOwner(bootstrapPool, {
    email,
    password: PASSWORD,
    workspaceName: `Workspace ${email}`,
  });
  const login = await loginWithPassword(runtimePool, {
    identifier: email,
    password: PASSWORD,
    clientIp: ip,
  });
  if (login.kind !== "ok") throw new Error("Could not log in Slice 7 fixture");
  const session = await resolveStagingSession(runtimePool, login.token);
  if (!session) throw new Error("Could not resolve Slice 7 session");
  return session;
}

async function authorize(
  pool: Pool,
  session: StagingSession,
  provider: BoxOAuthProviderDouble,
  code: string,
  now?: Date,
) {
  const begun = await beginStagingBoxConnect(pool, session, provider, now);
  const url = new URL(begun.authorizationUrl);
  if (!provider.codes.has(code)) provider.addCode(code, "box-a", ["root_readonly"]);
  return {
    state: url.searchParams.get("state") ?? "",
    expiresAt: begun.expiresAt,
  };
}

describePg("PostgreSQL Slice 7 customer-specific Box authorization", () => {
  let isolated: IsolatedPostgres;
  let runtime: RuntimePostgresRole;
  let ownerA: StagingSession;
  let ownerB: StagingSession;

  beforeAll(async () => {
    process.env.BOX_TOKEN_ENCRYPTION_KEYS = JSON.stringify(KEYS);
    process.env.BOX_TOKEN_ENCRYPTION_ACTIVE_KEY_ID = "old";
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    runtime = await createRuntimePostgresRole(isolated);
    ownerA = await createVerifiedOwner(
      runtime.pool,
      isolated.pool,
      `box-oauth-a-${randomUUID()}@example.test`,
      "203.0.113.71",
    );
    ownerB = await createVerifiedOwner(
      runtime.pool,
      isolated.pool,
      `box-oauth-b-${randomUUID()}@example.test`,
      "203.0.113.72",
    );
  });

  beforeEach(() => {
    process.env.BOX_TOKEN_ENCRYPTION_KEYS = JSON.stringify(KEYS);
    process.env.BOX_TOKEN_ENCRYPTION_ACTIVE_KEY_ID = "old";
  });

  afterAll(async () => {
    delete process.env.BOX_TOKEN_ENCRYPTION_KEYS;
    delete process.env.BOX_TOKEN_ENCRYPTION_ACTIVE_KEY_ID;
    if (runtime) await runtime.teardown();
    if (isolated) await isolated.teardown();
  });

  it("rejects altered, expired, reused and wrong-user OAuth state", async () => {
    const provider = providerWithFixtures();
    const validA = await authorize(runtime.pool, ownerA, provider, "code-valid", new Date());
    await expect(
      completeStagingBoxConnect(runtime.pool, ownerA, provider, {
        state: `${validA.state}-altered`,
        code: "code-valid",
      }),
    ).rejects.toMatchObject({ code: "BOX_OAUTH_DENIED" });

    const expired = await authorize(
      runtime.pool,
      ownerA,
      provider,
      "code-expired",
      new Date(Date.now() - 20 * 60 * 1000),
    );
    await expect(
      completeStagingBoxConnect(runtime.pool, ownerA, provider, {
        state: expired.state,
        code: "code-expired",
      }),
    ).rejects.toMatchObject({ code: "BOX_OAUTH_DENIED" });

    const wrongUser = await authorize(runtime.pool, ownerA, provider, "code-wrong-user");
    await expect(
      completeStagingBoxConnect(runtime.pool, ownerB, provider, {
        state: wrongUser.state,
        code: "code-wrong-user",
      }),
    ).rejects.toMatchObject({ code: "BOX_OAUTH_DENIED" });

    const reusable = await authorize(runtime.pool, ownerA, provider, "code-reuse");
    await completeStagingBoxConnect(runtime.pool, ownerA, provider, {
      state: reusable.state,
      code: "code-reuse",
    });
    await expect(
      completeStagingBoxConnect(runtime.pool, ownerA, provider, {
        state: reusable.state,
        code: "code-reuse",
      }),
    ).rejects.toMatchObject({ code: "BOX_OAUTH_DENIED" });
  });

  it("stores encrypted per-workspace tokens and never returns them", async () => {
    const provider = providerWithFixtures();
    const session = await createVerifiedOwner(
      runtime.pool,
      isolated.pool,
      `box-encrypted-${randomUUID()}@example.test`,
      "203.0.113.73",
    );
    const { state } = await authorize(runtime.pool, session, provider, "code-encrypted");
    const connection = await completeStagingBoxConnect(runtime.pool, session, provider, {
      state,
      code: "code-encrypted",
    });
    expect(connection.providerEmail).toBe("owner-a@box.test");

    const row = await withPostgresTransaction(runtime.pool, session, async (client) => {
      const result = await client.query<{
        encrypted_access_token: string;
        encrypted_refresh_token: string | null;
        token_key_id: string;
      }>(
        `SELECT encrypted_access_token, encrypted_refresh_token, token_key_id
           FROM box_connections WHERE workspace_id = $1 AND id = $2`,
        [session.workspaceId, connection.id],
      );
      return result.rows[0];
    });
    expect(row.token_key_id).toBe("old");
    expect(row.encrypted_access_token).not.toContain("access:box-a");
    expect(row.encrypted_access_token).not.toContain("refresh:box-a");
    expect(row.encrypted_refresh_token).not.toContain("box-a");
    expect(JSON.stringify(await listStagingBoxConnections(runtime.pool, session))).not.toContain(
      "access:box-a",
    );
  });

  it("rotates token keys and keeps only least-privilege scopes", async () => {
    const provider = providerWithFixtures();
    const session = await createVerifiedOwner(
      runtime.pool,
      isolated.pool,
      `box-rotate-${randomUUID()}@example.test`,
      "203.0.113.74",
    );
    const { state } = await authorize(runtime.pool, session, provider, "code-rotate");
    const connection = await completeStagingBoxConnect(runtime.pool, session, provider, {
      state,
      code: "code-rotate",
    });
    await selectStagingBoxFolder(runtime.pool, session, provider, {
      connectionId: connection.id,
      folderId: "a-root",
    });

    process.env.BOX_TOKEN_ENCRYPTION_ACTIVE_KEY_ID = "active";
    await expect(rotateStagingBoxTokenKeys(runtime.pool, session)).resolves.toEqual({
      rotated: 1,
    });
    const row = await withPostgresTransaction(runtime.pool, session, async (client) => {
      const result = await client.query<{ token_key_id: string }>(
        "SELECT token_key_id FROM box_connections WHERE workspace_id = $1 AND id = $2",
        [session.workspaceId, connection.id],
      );
      return result.rows[0];
    });
    expect(row.token_key_id).toBe("active");
    await expect(
      listStagingBoxFolder(runtime.pool, session, provider, {
        connectionId: connection.id,
        folderId: "a-root",
      }),
    ).resolves.toHaveLength(1);

    provider.addCode("code-extra", "box-a", ["root_readonly", "root_readwrite"]);
    const denied = await authorize(runtime.pool, session, provider, "code-extra");
    await expect(
      completeStagingBoxConnect(runtime.pool, session, provider, {
        state: denied.state,
        code: "code-extra",
      }),
    ).rejects.toMatchObject({ code: "BOX_RESTRICTED" });
  });

  it("enforces the folder allowlist for listings and rejected imports", async () => {
    const provider = providerWithFixtures();
    const session = await createVerifiedOwner(
      runtime.pool,
      isolated.pool,
      `box-folder-${randomUUID()}@example.test`,
      "203.0.113.75",
    );
    const { state } = await authorize(runtime.pool, session, provider, "code-folder");
    const connection = await completeStagingBoxConnect(runtime.pool, session, provider, {
      state,
      code: "code-folder",
    });
    await expect(
      listStagingBoxFolder(runtime.pool, session, provider, {
        connectionId: connection.id,
        folderId: "a-root",
      }),
    ).rejects.toBeInstanceOf(BoxOAuthError);

    await selectStagingBoxFolder(runtime.pool, session, provider, {
      connectionId: connection.id,
      folderId: "a-root",
    });
    await expect(
      listStagingBoxFolder(runtime.pool, session, provider, {
        connectionId: connection.id,
        folderId: "a-outside",
      }),
    ).rejects.toMatchObject({ code: "BOX_RESTRICTED" });
    await expect(
      importStagingBoxFiles(runtime.pool, session, provider, {
        connectionId: connection.id,
        fileIds: ["a-outside-file"],
      }),
    ).rejects.toMatchObject({ code: "BOX_RESTRICTED" });
  });

  it("marks expired access and provider download failures without phantom evidence", async () => {
    const provider = providerWithFixtures();
    const session = await createVerifiedOwner(
      runtime.pool,
      isolated.pool,
      `box-failure-${randomUUID()}@example.test`,
      "203.0.113.76",
    );
    const { state } = await authorize(runtime.pool, session, provider, "code-failure");
    const connection = await completeStagingBoxConnect(runtime.pool, session, provider, {
      state,
      code: "code-failure",
    });
    await selectStagingBoxFolder(runtime.pool, session, provider, {
      connectionId: connection.id,
      folderId: "a-root",
    });
    const tokenRow = await withPostgresTransaction(runtime.pool, session, async (client) => {
      const result = await client.query<{
        encrypted_access_token: string;
        token_key_id: string;
        provider_subject: string;
      }>(
        `SELECT encrypted_access_token, token_key_id, provider_subject
           FROM box_connections WHERE workspace_id = $1 AND id = $2`,
        [session.workspaceId, connection.id],
      );
      return result.rows[0];
    });
    const accessToken = decryptIntegrationSecret(
      { ciphertext: tokenRow.encrypted_access_token, keyId: tokenRow.token_key_id },
      `box.access:${session.workspaceId}:${tokenRow.provider_subject}`,
    );
    provider.expireToken(accessToken);
    await expect(
      listStagingBoxFolder(runtime.pool, session, provider, {
        connectionId: connection.id,
        folderId: "a-root",
      }),
    ).rejects.toMatchObject({ code: "BOX_REAUTH" });

    const freshProvider = providerWithFixtures();
    const fresh = await createVerifiedOwner(
      runtime.pool,
      isolated.pool,
      `box-download-failure-${randomUUID()}@example.test`,
      "203.0.113.77",
    );
    const freshState = await authorize(runtime.pool, fresh, freshProvider, "code-fail-import");
    const freshConnection = await completeStagingBoxConnect(
      runtime.pool,
      fresh,
      freshProvider,
      { state: freshState.state, code: "code-fail-import" },
    );
    await selectStagingBoxFolder(runtime.pool, fresh, freshProvider, {
      connectionId: freshConnection.id,
      folderId: "a-root",
    });
    freshProvider.downloadError = new BoxOAuthError(
      "BOX_RETRYABLE",
      "Box download is temporarily unavailable.",
      true,
    );
    await expect(
      importStagingBoxFiles(runtime.pool, fresh, freshProvider, {
        connectionId: freshConnection.id,
        fileIds: ["a-file"],
      }),
    ).rejects.toMatchObject({ code: "BOX_RETRYABLE" });
    await expect(
      listStagingBoxEvidence(runtime.pool, fresh, freshConnection.id),
    ).resolves.toEqual([]);
  });
});
