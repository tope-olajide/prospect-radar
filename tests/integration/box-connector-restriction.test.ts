import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { closePostgresStagingPool } from "@/db/postgres/pool";
import { GET as boxGET } from "@/app/api/stage/box/route";
import { POST as connectPOST } from "@/app/api/stage/box/connect/route";
import { GET as callbackGET } from "@/app/api/stage/box/callback/route";
import { GET as foldersGET } from "@/app/api/stage/box/folders/route";
import { POST as selectPOST } from "@/app/api/stage/box/folders/select/route";
import { POST as importPOST } from "@/app/api/stage/box/files/import/route";
import { POST as disconnectPOST } from "@/app/api/stage/box/disconnect/route";
import { GET as evidenceGET } from "@/app/api/stage/box/evidence/route";
import { ConnectorBoxOAuthProvider } from "@/integrations/box/connector-provider";
import {
  STAGE_CSRF_COOKIE,
  STAGE_SESSION_COOKIE,
  bootstrapStagingOwner,
  loginWithPassword,
  resolveStagingSession,
  type StagingSession,
} from "@/modules/auth/postgres";
import {
  createIsolatedPostgres,
  createRuntimePostgresRole,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
  type RuntimePostgresRole,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;
const PASSWORD = "Shared-box-restriction-horse-battery-91";
const CSRF = "shared-box-csrf-token";

async function createOwner(
  runtimePool: Pool,
  bootstrapPool: Pool,
  label: string,
): Promise<{ session: StagingSession; token: string }> {
  const email = `box-restriction-${label}-${randomUUID()}@example.test`;
  await bootstrapStagingOwner(bootstrapPool, {
    email,
    password: PASSWORD,
    workspaceName: `Box restriction ${label}`,
  });
  const login = await loginWithPassword(runtimePool, {
    identifier: email,
    password: PASSWORD,
    clientIp: label === "owner" ? "203.0.113.70" : "203.0.113.71",
  });
  if (login.kind !== "ok") throw new Error("Could not log in Box restriction fixture");
  const session = await resolveStagingSession(runtimePool, login.token);
  if (!session) throw new Error("Could not resolve Box restriction session");
  return { session, token: login.token };
}

function request(path: string, token: string, method = "GET", body?: unknown) {
  return new Request(`http://localhost${path}`, {
    method,
    headers: {
      origin: "http://localhost",
      "content-type": "application/json",
      "x-csrf-token": CSRF,
      cookie: `${STAGE_SESSION_COOKIE}=${token}; ${STAGE_CSRF_COOKIE}=${CSRF}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describePg("Shared Box connector restriction by workspace", () => {
  let isolated: IsolatedPostgres;
  let runtime: RuntimePostgresRole;
  let owner: { session: StagingSession; token: string };
  let other: { session: StagingSession; token: string };

  const getFolder = vi.fn(async (_token: string, folderId: string) => ({
    id: folderId,
    name: folderId === "0" ? "All Files" : "Approved folder",
    parentId: folderId === "0" ? null : "0",
  }));
  const listFolder = vi.fn(async () => [
    {
      type: "file" as const,
      id: "shared-file",
      name: "staging-evidence.txt",
      parentId: "approved-folder",
      size: 21,
      mime: "text/plain",
      versionId: "v1",
    },
  ]);
  const getFile = vi.fn(async (_token: string, fileId: string) => ({
    id: fileId,
    name: "staging-evidence.txt",
    size: 21,
    mime: "text/plain",
    versionId: "v1",
    parentId: "approved-folder",
    modifiedAt: "2026-01-01T00:00:00.000Z",
  }));
  const downloadFile = vi.fn(async () =>
    Buffer.from("Evidence text from Box", "utf8"),
  );
  const ensureConnected = vi.fn(async () => undefined);

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    runtime = await createRuntimePostgresRole(isolated);
    owner = await createOwner(runtime.pool, isolated.pool, "owner");
    other = await createOwner(runtime.pool, isolated.pool, "other");

    process.env.POSTGRES_STAGING_ENABLED = "true";
    process.env.POSTGRES_STAGING_DATABASE_URL = runtime.connectionString;
    process.env.POSTGRES_STAGING_TEST_SCHEMA = isolated.schema;
    process.env.BOX_STAGING_ENABLED = "true";
    process.env.PROSPECT_RADAR_SPRITE_CONNECTORS_ENABLED = "true";
    process.env.BOX_SHARED_CONNECTOR_WORKSPACE_IDS = owner.session.workspaceId;

    vi.spyOn(ConnectorBoxOAuthProvider.prototype, "ensureConnected").mockImplementation(
      ensureConnected,
    );
    vi.spyOn(ConnectorBoxOAuthProvider.prototype, "getFolder").mockImplementation(
      getFolder,
    );
    vi.spyOn(ConnectorBoxOAuthProvider.prototype, "listFolder").mockImplementation(
      listFolder,
    );
    vi.spyOn(ConnectorBoxOAuthProvider.prototype, "getFile").mockImplementation(
      getFile,
    );
    vi.spyOn(ConnectorBoxOAuthProvider.prototype, "downloadFile").mockImplementation(
      downloadFile,
    );
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    delete process.env.POSTGRES_STAGING_ENABLED;
    delete process.env.POSTGRES_STAGING_DATABASE_URL;
    delete process.env.POSTGRES_STAGING_TEST_SCHEMA;
    delete process.env.BOX_STAGING_ENABLED;
    delete process.env.PROSPECT_RADAR_SPRITE_CONNECTORS_ENABLED;
    delete process.env.BOX_SHARED_CONNECTOR_WORKSPACE_IDS;
    await closePostgresStagingPool();
    if (runtime) await runtime.teardown();
    if (isolated) await isolated.teardown();
  });

  it("lets the trusted owner workspace connect, browse, import and read evidence", async () => {
    const listedBefore = await boxGET(request("/api/stage/box", owner.token));
    expect(listedBefore.status).toBe(200);
    const beforeJson = await listedBefore.json();
    expect(beforeJson.configured).toBe(true);
    expect(beforeJson.restricted).toBe(false);
    expect(beforeJson.connections).toEqual([]);

    const started = await connectPOST(
      request("/api/stage/box/connect", owner.token, "POST"),
    );
    expect(started.status).toBe(201);
    expect(ensureConnected).toHaveBeenCalledTimes(1);

    const listed = await boxGET(request("/api/stage/box", owner.token));
    const payload = await listed.json();
    expect(payload.restricted).toBe(false);
    const connection = payload.connections.find(
      (item: { status: string }) => item.status === "connected",
    );
    expect(connection).toBeTruthy();

    const selected = await selectPOST(
      request("/api/stage/box/folders/select", owner.token, "POST", {
        connectionId: connection.id,
        folderId: "approved-folder",
      }),
    );
    expect(selected.status).toBe(200);

    const folder = await foldersGET(
      request(
        `/api/stage/box/folders?connectionId=${connection.id}&folderId=approved-folder`,
        owner.token,
      ),
    );
    expect(folder.status).toBe(200);
    expect(JSON.stringify(await folder.json())).toContain("staging-evidence.txt");

    const imported = await importPOST(
      request("/api/stage/box/files/import", owner.token, "POST", {
        connectionId: connection.id,
        fileIds: ["shared-file"],
      }),
    );
    expect(imported.status).toBe(200);
    expect(JSON.stringify(await imported.json())).toContain('"status":"indexed"');

    const evidence = await evidenceGET(
      request(`/api/stage/box/evidence?connectionId=${connection.id}`, owner.token),
    );
    expect(evidence.status).toBe(200);
    expect(JSON.stringify(await evidence.json())).toContain("staging-evidence.txt");
  });

  it("blocks every Box endpoint for another workspace without calling the provider, even with an existing connection row", async () => {
    const otherConnectionId = randomUUID();
    await isolated.pool.query(
      `INSERT INTO box_connections
         (id, workspace_id, owner_user_id, provider_subject, provider_email,
          encrypted_access_token, encrypted_refresh_token, token_key_id,
          scopes_json, status, expires_at, connected_at, created_at, updated_at)
       VALUES ($1, $2, $3, 'sprite-connector', NULL, 'connector', NULL,
               'connector', '["root_readwrite"]'::jsonb, 'connected', NULL,
               now(), now(), now())`,
      [otherConnectionId, other.session.workspaceId, other.session.userId],
    );
    vi.clearAllMocks();

    const listed = await boxGET(request("/api/stage/box", other.token));
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual({
      configured: false,
      restricted: true,
      connections: [],
    });

    const connect = await connectPOST(
      request("/api/stage/box/connect", other.token, "POST"),
    );
    expect(connect.status).toBe(403);
    expect((await connect.json()).code).toBe("BOX_RESTRICTED");

    const folders = await foldersGET(
      request(
        `/api/stage/box/folders?connectionId=${otherConnectionId}&folderId=0`,
        other.token,
      ),
    );
    expect(folders.status).toBe(403);
    expect((await folders.json()).code).toBe("BOX_RESTRICTED");

    const select = await selectPOST(
      request("/api/stage/box/folders/select", other.token, "POST", {
        connectionId: otherConnectionId,
        folderId: "approved-folder",
      }),
    );
    expect(select.status).toBe(403);
    expect((await select.json()).code).toBe("BOX_RESTRICTED");

    const imported = await importPOST(
      request("/api/stage/box/files/import", other.token, "POST", {
        connectionId: otherConnectionId,
        fileIds: ["shared-file"],
      }),
    );
    expect(imported.status).toBe(403);
    expect((await imported.json()).code).toBe("BOX_RESTRICTED");

    const evidence = await evidenceGET(
      request(
        `/api/stage/box/evidence?connectionId=${otherConnectionId}`,
        other.token,
      ),
    );
    expect(evidence.status).toBe(403);
    expect((await evidence.json()).code).toBe("BOX_RESTRICTED");

    const callback = await callbackGET(
      request("/api/stage/box/callback?state=forged&code=forged", other.token),
    );
    expect(callback.headers.get("location")).toContain("box=restricted");

    expect(ensureConnected).not.toHaveBeenCalled();
    expect(getFolder).not.toHaveBeenCalled();
    expect(listFolder).not.toHaveBeenCalled();
    expect(getFile).not.toHaveBeenCalled();
    expect(downloadFile).not.toHaveBeenCalled();

    // Disconnect stays available so a workspace can always clean up local state.
    const disconnected = await disconnectPOST(
      request("/api/stage/box/disconnect", other.token, "POST", {
        connectionId: otherConnectionId,
      }),
    );
    expect(disconnected.status).toBe(200);
    const remaining = await isolated.pool.query<{
      status: string;
      revoked_at: Date | null;
    }>(
      "SELECT status, revoked_at FROM box_connections WHERE workspace_id = $1",
      [other.session.workspaceId],
    );
    expect(remaining.rows).toHaveLength(1);
    expect(remaining.rows[0]?.status).toBe("revoked");
    expect(remaining.rows[0]?.revoked_at).not.toBeNull();
  });

  it("fails closed when the allowlist is missing or empty", async () => {
    vi.clearAllMocks();
    delete process.env.BOX_SHARED_CONNECTOR_WORKSPACE_IDS;
    try {
      const listed = await boxGET(request("/api/stage/box", owner.token));
      expect(listed.status).toBe(200);
      expect(await listed.json()).toEqual({
        configured: false,
        restricted: true,
        connections: [],
      });
      const connect = await connectPOST(
        request("/api/stage/box/connect", owner.token, "POST"),
      );
      expect(connect.status).toBe(403);
      expect((await connect.json()).code).toBe("BOX_RESTRICTED");

      process.env.BOX_SHARED_CONNECTOR_WORKSPACE_IDS = "not-a-uuid";
      const stillBlocked = await boxGET(request("/api/stage/box", owner.token));
      expect((await stillBlocked.json()).restricted).toBe(true);

      const folders = await foldersGET(
        request("/api/stage/box/folders?connectionId=00000000-0000-4000-8000-000000000000&folderId=0", owner.token),
      );
      expect(folders.status).toBe(403);
      expect((await folders.json()).code).toBe("BOX_RESTRICTED");

      expect(ensureConnected).not.toHaveBeenCalled();
      expect(getFolder).not.toHaveBeenCalled();
      expect(listFolder).not.toHaveBeenCalled();
    } finally {
      process.env.BOX_SHARED_CONNECTOR_WORKSPACE_IDS = owner.session.workspaceId;
    }
  });
});
