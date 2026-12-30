import { randomBytes, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { getPostgresStagingPool, closePostgresStagingPool } from "@/db/postgres/pool";
import { GET as boxGET } from "@/app/api/stage/box/route";
import { POST as connectPOST } from "@/app/api/stage/box/connect/route";
import { GET as callbackGET } from "@/app/api/stage/box/callback/route";
import { GET as foldersGET } from "@/app/api/stage/box/folders/route";
import { POST as selectPOST } from "@/app/api/stage/box/folders/select/route";
import { POST as importPOST } from "@/app/api/stage/box/files/import/route";
import { POST as disconnectPOST } from "@/app/api/stage/box/disconnect/route";
import { GET as evidenceGET } from "@/app/api/stage/box/evidence/route";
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
const PASSWORD = "Slice7-isolation-horse-battery-91";
const CSRF = "slice7-box-csrf-token";
const KEYS = { active: randomBytes(32).toString("base64") };

async function createOwner(
  runtimePool: Pool,
  bootstrapPool: Pool,
  label: string,
): Promise<{ session: StagingSession; token: string }> {
  const email = `box-isolation-${label}-${randomUUID()}@example.test`;
  await bootstrapStagingOwner(bootstrapPool, {
    email,
    password: PASSWORD,
    workspaceName: `Box isolation ${label}`,
  });
  const login = await loginWithPassword(runtimePool, {
    identifier: email,
    password: PASSWORD,
    clientIp: label === "a" ? "203.0.113.80" : "203.0.113.81",
  });
  if (login.kind !== "ok") throw new Error("Could not log in Box isolation fixture");
  const session = await resolveStagingSession(runtimePool, login.token);
  if (!session) throw new Error("Could not resolve Box isolation session");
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

async function connectBox(token: string) {
  const started = await connectPOST(
    request("/api/stage/box/connect", token, "POST"),
  );
  expect(started.status).toBe(201);
  const data = (await started.json()) as { authorizationUrl: string };
  const authorize = new URL(data.authorizationUrl);
  const callback = await callbackGET(
    request(
      `/api/stage/box/callback?state=${encodeURIComponent(
        authorize.searchParams.get("state") ?? "",
      )}&code=${encodeURIComponent(authorize.searchParams.get("code") ?? "")}`,
      token,
    ),
  );
  expect(callback.headers.get("location")).toContain("box=connected");
  const listed = await boxGET(request("/api/stage/box", token));
  expect(listed.status).toBe(200);
  const payload = (await listed.json()) as {
    connections: Array<{ id: string; providerEmail: string; status: string }>;
  };
  const connection = payload.connections.find((item) => item.status === "connected");
  if (!connection) throw new Error("Box connection was not created");
  return connection;
}

describePg("PostgreSQL Slice 7 real-route Box isolation", () => {
  let isolated: IsolatedPostgres;
  let runtime: RuntimePostgresRole;
  let a: { session: StagingSession; token: string };
  let b: { session: StagingSession; token: string };

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    runtime = await createRuntimePostgresRole(isolated);
    a = await createOwner(runtime.pool, isolated.pool, "a");
    b = await createOwner(runtime.pool, isolated.pool, "b");

    process.env.POSTGRES_STAGING_ENABLED = "true";
    process.env.POSTGRES_STAGING_DATABASE_URL = runtime.connectionString;
    process.env.POSTGRES_STAGING_TEST_SCHEMA = isolated.schema;
    process.env.BOX_STAGING_ENABLED = "true";
    process.env.BOX_STAGING_TEST_DOUBLE = "true";
    process.env.BOX_OAUTH_REDIRECT_URI = "http://localhost/api/stage/box/callback";
    process.env.BOX_TOKEN_ENCRYPTION_KEYS = JSON.stringify(KEYS);
    process.env.BOX_TOKEN_ENCRYPTION_ACTIVE_KEY_ID = "active";
  });

  afterAll(async () => {
    delete process.env.POSTGRES_STAGING_ENABLED;
    delete process.env.POSTGRES_STAGING_DATABASE_URL;
    delete process.env.POSTGRES_STAGING_TEST_SCHEMA;
    delete process.env.BOX_STAGING_ENABLED;
    delete process.env.BOX_STAGING_TEST_DOUBLE;
    delete process.env.BOX_OAUTH_REDIRECT_URI;
    delete process.env.BOX_TOKEN_ENCRYPTION_KEYS;
    delete process.env.BOX_TOKEN_ENCRYPTION_ACTIVE_KEY_ID;
    await closePostgresStagingPool();
    if (runtime) await runtime.teardown();
    if (isolated) await isolated.teardown();
  });

  it("connects, approves a folder, imports and serves evidence only to its workspace", async () => {
    const connectionA = await connectBox(a.token);
    const connectionB = await connectBox(b.token);

    const root = await foldersGET(
      request(
        `/api/stage/box/folders?connectionId=${connectionA.id}&folderId=0`,
        a.token,
      ),
    );
    expect(root.status).toBe(200);
    const rootJson = await root.json();
    expect(JSON.stringify(rootJson)).toContain("Approved evidence");
    expect(JSON.stringify(rootJson)).not.toContain("access:");

    const select = await selectPOST(
      request("/api/stage/box/folders/select", a.token, "POST", {
        connectionId: connectionA.id,
        folderId: "approved-folder",
      }),
    );
    expect(select.status).toBe(200);

    const folder = await foldersGET(
      request(
        `/api/stage/box/folders?connectionId=${connectionA.id}&folderId=approved-folder`,
        a.token,
      ),
    );
    expect(folder.status).toBe(200);
    expect(JSON.stringify(await folder.json())).toContain("staging-evidence.txt");

    const imported = await importPOST(
      request("/api/stage/box/files/import", a.token, "POST", {
        connectionId: connectionA.id,
        fileIds: ["browser-evidence-file"],
      }),
    );
    expect(imported.status).toBe(200);
    const importedJson = await imported.json();
    expect(JSON.stringify(importedJson)).toContain('"status":"indexed"');
    expect(JSON.stringify(importedJson)).not.toContain("access:");

    const evidenceA = await evidenceGET(
      request(`/api/stage/box/evidence?connectionId=${connectionA.id}`, a.token),
    );
    expect(evidenceA.status).toBe(200);
    expect(JSON.stringify(await evidenceA.json())).toContain("staging-evidence.txt");

    const crossConnection = await evidenceGET(
      request(`/api/stage/box/evidence?connectionId=${connectionA.id}`, b.token),
    );
    expect(crossConnection.status).toBe(404);

    const crossFolder = await foldersGET(
      request(
        `/api/stage/box/folders?connectionId=${connectionA.id}&folderId=0`,
        b.token,
      ),
    );
    expect(crossFolder.status).toBe(404);

    const crossImport = await importPOST(
      request("/api/stage/box/files/import", b.token, "POST", {
        connectionId: connectionA.id,
        fileIds: ["browser-evidence-file"],
      }),
    );
    expect(crossImport.status).toBe(404);

    const crossDisconnect = await disconnectPOST(
      request("/api/stage/box/disconnect", b.token, "POST", {
        connectionId: connectionA.id,
      }),
    );
    expect(crossDisconnect.status).toBe(404);

    const disconnected = await disconnectPOST(
      request("/api/stage/box/disconnect", a.token, "POST", {
        connectionId: connectionA.id,
      }),
    );
    expect(disconnected.status).toBe(200);
    const afterDisconnect = await evidenceGET(
      request(`/api/stage/box/evidence?connectionId=${connectionA.id}`, a.token),
    );
    expect(afterDisconnect.status).toBe(200);
    expect(JSON.stringify(await afterDisconnect.json())).toContain("staging-evidence.txt");
    const folderAfterDisconnect = await foldersGET(
      request(
        `/api/stage/box/folders?connectionId=${connectionA.id}&folderId=approved-folder`,
        a.token,
      ),
    );
    expect(folderAfterDisconnect.status).toBe(409);
    expect(connectionB.id).not.toBe(connectionA.id);
  });

  it("rejects a changed callback state and keeps B unaffected", async () => {
    const started = await connectPOST(request("/api/stage/box/connect", a.token, "POST"));
    expect(started.status).toBe(201);
    const data = (await started.json()) as { authorizationUrl: string };
    const authorize = new URL(data.authorizationUrl);
    const state = authorize.searchParams.get("state") ?? "";
    const code = authorize.searchParams.get("code") ?? "";
    const before = await boxGET(request("/api/stage/box", b.token));
    const beforeJson = await before.json();

    const callback = await callbackGET(
      request(
        `/api/stage/box/callback?state=${encodeURIComponent(state)}x&code=${encodeURIComponent(code)}`,
        a.token,
      ),
    );
    expect(callback.headers.get("location")).toContain("box=box_oauth_denied");

    const after = await boxGET(request("/api/stage/box", b.token));
    expect(await after.json()).toEqual(beforeJson);
    expect(getPostgresStagingPool()).toBeDefined();
  });
});
