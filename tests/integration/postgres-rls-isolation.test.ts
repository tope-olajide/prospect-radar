import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import {
  closePostgresStagingPool,
  withPostgresContext,
  withPostgresTransaction,
} from "@/db/postgres/pool";
import { GET as profileGET } from "@/app/api/stage/profile/route";
import { POST as factPOST } from "@/app/api/stage/profile/facts/route";
import { POST as decisionPOST } from "@/app/api/stage/profile/facts/[id]/decision/route";
import { PUT as onboardingPUT } from "@/app/api/stage/onboarding/route";
import {
  STAGE_CSRF_COOKIE,
  STAGE_SESSION_COOKIE,
  bootstrapStagingOwner,
  loginWithPassword,
  readStagingWorkspace,
  resolveStagingSession,
  type StagingSession,
} from "@/modules/auth/postgres";
import {
  createStagingManualFact,
  listStagingProfileFacts,
} from "@/modules/profile/postgres";
import {
  createIsolatedPostgres,
  createRuntimePostgresRole,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
  type RuntimePostgresRole,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;
const PASSWORD = "Slice4-rls-horse-battery-77";
const CSRF = "slice4-rls-csrf-token";

const TENANT_TABLES = [
  "legacy_aliases",
  "profiles",
  "profile_facts",
  "onboarding_state",
  "tracks",
  "box_connections",
  "box_oauth_states",
  "box_folders",
  "gemini_consents",
  "gemini_budgets",
  "gemini_request_results",
  "provider_contribution_refs",
  "evidence_files",
  "evidence_items",
  "fact_evidence",
  "review_flags",
  "opportunities",
  "opportunity_tracks",
  "source_observations",
  "business_signals",
  "jobs",
  "runs",
  "run_jobs",
  "run_steps",
  "outbox",
  "worker_leases",
  "provider_contributions",
  "packets",
  "generated_documents",
  "generated_document_facts",
  "document_revisions",
  "provider_policies",
  "provider_cache",
  "connector_readiness",
  "usage_ledger",
  "workspaces",
  "workspace_memberships",
  "sessions",
  "users",
  "auth_tokens",
  "workspace_schedules",
  "notification_settings",
  "notification_tokens",
  "notification_items",
  "notification_outbox",
  "notification_outbox_items",
];

describePg("PostgreSQL Slice 4 role-backed RLS isolation", () => {
  let isolated: IsolatedPostgres;
  let runtime: RuntimePostgresRole;
  let ownerA: { userId: string; workspaceId: string };
  let ownerB: { userId: string; workspaceId: string };
  let sessionA: StagingSession;
  let sessionB: StagingSession;
  let tokenA = "";
  let tokenB = "";
  let factAId: string;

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
    if (options.sessionToken) {
      cookies.push(`${STAGE_SESSION_COOKIE}=${options.sessionToken}`);
    }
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
    runtime = await createRuntimePostgresRole(isolated);

    ownerA = await bootstrapStagingOwner(isolated.pool, {
      email: "rls-owner-a@example.test",
      password: PASSWORD,
      workspaceName: "RLS workspace A",
    });
    ownerB = await bootstrapStagingOwner(isolated.pool, {
      email: "rls-owner-b@example.test",
      password: PASSWORD,
      workspaceName: "RLS workspace B",
    });

    const loginA = await loginWithPassword(runtime.pool, {
      identifier: "rls-owner-a@example.test",
      password: PASSWORD,
      clientIp: "203.0.113.10",
    });
    const loginB = await loginWithPassword(runtime.pool, {
      identifier: "rls-owner-b@example.test",
      password: PASSWORD,
      clientIp: "203.0.113.11",
    });
    expect(loginA.kind).toBe("ok");
    expect(loginB.kind).toBe("ok");
    if (loginA.kind !== "ok" || loginB.kind !== "ok") {
      throw new Error("RLS fixture logins failed");
    }
    const resolvedA = await resolveStagingSession(runtime.pool, loginA.token);
    const resolvedB = await resolveStagingSession(runtime.pool, loginB.token);
    if (!resolvedA || !resolvedB) throw new Error("RLS fixture sessions failed");
    sessionA = resolvedA;
    sessionB = resolvedB;
    tokenA = loginA.token;
    tokenB = loginB.token;

    for (const owner of [ownerA, ownerB]) {
      await isolated.pool.query(
        `INSERT INTO profiles (id, workspace_id, updated_at)
         VALUES ($1, $2, now())
         ON CONFLICT (workspace_id) DO NOTHING`,
        [randomUUID(), owner.workspaceId],
      );
    }

    const fact = await createStagingManualFact(runtime.pool, sessionA, {
      type: "skill",
      key: "rls-proof",
      value: { text: "Tenant A only" },
    });
    if (!fact) throw new Error("RLS fixture fact failed");
    factAId = fact.id;

    process.env.POSTGRES_STAGING_ENABLED = "true";
    process.env.POSTGRES_STAGING_DATABASE_URL = runtime.connectionString;
    process.env.POSTGRES_STAGING_TEST_SCHEMA = isolated.schema;
  });

  afterAll(async () => {
    delete process.env.POSTGRES_STAGING_ENABLED;
    delete process.env.POSTGRES_STAGING_DATABASE_URL;
    delete process.env.POSTGRES_STAGING_TEST_SCHEMA;
    await closePostgresStagingPool();
    if (runtime) await runtime.teardown();
    if (isolated) await isolated.teardown();
  });

  it("uses a login role that is not an owner and cannot bypass RLS", async () => {
    const role = await isolated.pool.query<{
      rolsuper: boolean;
      rolbypassrls: boolean;
      rolcreaterole: boolean;
      rolcreatedb: boolean;
      rolinherit: boolean;
    }>(
      `SELECT rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolinherit
         FROM pg_roles WHERE rolname = $1`,
      [runtime.role],
    );
    expect(role.rows[0]).toMatchObject({
      rolsuper: false,
      rolbypassrls: false,
      rolcreaterole: false,
      rolcreatedb: false,
      rolinherit: false,
    });

    await expect(
      runtime.pool.query("SET ROLE postgres"),
    ).rejects.toThrow(/permission denied to set role/i);

    const owners = await isolated.pool.query<{ table_name: string }>(
      `SELECT table_name
         FROM information_schema.tables
        WHERE table_schema = $1 AND table_type = 'BASE TABLE'`,
      [isolated.schema],
    );
    expect(owners.rows.length).toBeGreaterThan(30);
    const ownership = await isolated.pool.query<{ relowner: string }>(
      `SELECT DISTINCT pg_get_userbyid(c.relowner) AS relowner
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = $1 AND c.relkind = 'r' AND c.relname = 'profiles'`,
      [isolated.schema],
    );
    expect(ownership.rows[0]?.relowner).not.toBe(runtime.role);
  });

  it("forces RLS on every customer table with no outright allow-all policy", async () => {
    const tables = await isolated.pool.query<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = $1 AND c.relkind = 'r'
          AND c.relname = ANY($2::text[])`,
      [isolated.schema, TENANT_TABLES],
    );
    expect(new Set(tables.rows.map((row) => row.relname))).toEqual(
      new Set(TENANT_TABLES),
    );
    for (const table of tables.rows) {
      expect(table.relrowsecurity, table.relname).toBe(true);
      expect(table.relforcerowsecurity, table.relname).toBe(true);
    }

    const broadPolicies = await isolated.pool.query<{ tablename: string; policyname: string }>(
      `SELECT tablename, policyname
         FROM pg_policies
        WHERE schemaname = $1
          AND tablename = ANY($2::text[])
          AND (qual = 'true' OR with_check = 'true')`,
      [isolated.schema, TENANT_TABLES],
    );
    expect(broadPolicies.rows).toEqual([]);
  });

  it("returns no tenant rows with no context and isolates A from B", async () => {
    const noContext = await runtime.pool.query<{ count: string }>(
      `SELECT count(*) AS count FROM profiles`,
    );
    expect(noContext.rows[0].count).toBe("0");
    const directA = await withPostgresTransaction(runtime.pool, sessionA, async (client) => {
      const profiles = await client.query<{ workspace_id: string }>(
        "SELECT workspace_id FROM profiles",
      );
      const crossRead = await client.query(
        "SELECT 1 FROM profile_facts WHERE workspace_id = $1",
        [ownerB.workspaceId],
      );
      const crossUpdate = await client.query(
        "UPDATE workspaces SET name = $2 WHERE id = $1",
        [ownerB.workspaceId, "Hostile rename"],
      );
      return {
        profiles: profiles.rows.map((row) => row.workspace_id),
        crossReadCount: crossRead.rowCount ?? 0,
        crossUpdateCount: crossUpdate.rowCount ?? 0,
      };
    });
    expect(directA.profiles).toEqual([ownerA.workspaceId]);
    expect(directA.crossReadCount).toBe(0);
    expect(directA.crossUpdateCount).toBe(0);
    expect((await listStagingProfileFacts(runtime.pool, sessionA)).map((fact) => fact.id)).toContain(factAId);
    expect(await listStagingProfileFacts(runtime.pool, sessionB)).toEqual([]);
    expect((await readStagingWorkspace(runtime.pool, sessionA))?.id).toBe(ownerA.workspaceId);
    expect((await readStagingWorkspace(runtime.pool, sessionB))?.id).toBe(ownerB.workspaceId);
  });

  it("rejects a cross-tenant parent reference through the composite foreign key", async () => {
    const trackId = randomUUID();
    const insert = () =>
      isolated.pool.query(
        `INSERT INTO tracks
           (id, workspace_id, profile_id, type, active, preferences_json,
            scoring_weights_json, search_strategy_json, updated_at)
         VALUES ($1, $2, (SELECT id FROM profiles WHERE workspace_id = $3),
                 'career', false, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, now())`,
        [trackId, ownerB.workspaceId, ownerA.workspaceId],
      );
    await expect(insert()).rejects.toMatchObject({ code: "23503" });

    const trackA = randomUUID();
    await isolated.pool.query(
      `INSERT INTO tracks
         (id, workspace_id, profile_id, type, active, preferences_json,
          scoring_weights_json, search_strategy_json, updated_at)
       VALUES ($1, $2, (SELECT id FROM profiles WHERE workspace_id = $2),
               'career', false, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, now())`,
      [trackA, ownerA.workspaceId],
    );
    await expect(
      isolated.pool.query("UPDATE tracks SET workspace_id = $2 WHERE id = $1", [
        trackA,
        ownerB.workspaceId,
      ]),
    ).rejects.toMatchObject({ code: "23503" });
  });

  it("clears context after commit and rollback, and does not leak across pooled connections", async () => {
    await withPostgresTransaction(runtime.pool, sessionA, async (client) => {
      await client.query("SELECT 1");
    });
    await expect(
      withPostgresTransaction(runtime.pool, sessionA, async () => {
        throw new Error("intentional rollback");
      }),
    ).rejects.toThrow("intentional rollback");

    const borrowed = await runtime.pool.connect();
    try {
      const leftovers = await borrowed.query<{
        workspaceId: string;
        userId: string;
      }>(
        `SELECT current_setting('app.workspace_id', true) AS "workspaceId",
                current_setting('app.user_id', true) AS "userId"`,
      );
      expect(leftovers.rows[0].workspaceId).not.toBe(ownerA.workspaceId);
      expect(leftovers.rows[0].userId).not.toBe(ownerA.userId);
      const visible = await borrowed.query<{ count: string }>(
        "SELECT count(*) AS count FROM profiles",
      );
      expect(visible.rows[0].count).toBe("0");
    } finally {
      borrowed.release();
    }

    const contexts = await Promise.all(
      [sessionA, sessionB].map((session) =>
        withPostgresTransaction(runtime.pool, session, async (client) => {
          await client.query("SELECT pg_sleep(0.05)");
          const own = await client.query<{ workspaceId: string }>(
            `SELECT current_setting('app.workspace_id', true) AS "workspaceId"`,
          );
          const rows = await client.query<{ workspaceId: string }>(
            "SELECT workspace_id AS \"workspaceId\" FROM profiles",
          );
          return {
            own: own.rows[0].workspaceId,
            visible: rows.rows.map((row) => row.workspaceId),
          };
        }),
      ),
    );
    expect(contexts.map((item) => item.own)).toEqual([
      ownerA.workspaceId,
      ownerB.workspaceId,
    ]);
    expect(contexts.map((item) => item.visible)).toEqual([
      [ownerA.workspaceId],
      [ownerB.workspaceId],
    ]);
  });

  it("keeps auth bootstrap narrow enough to log in but not to list accounts", async () => {
    await expect(
      withPostgresTransaction(runtime.pool, sessionA, (client) =>
        client.query("SELECT id FROM users"),
      ),
    ).resolves.toMatchObject({ rowCount: 1 });
    const narrow = await withPostgresContext(
      runtime.pool,
      { loginIdentifier: "rls-owner-a@example.test" },
      (client) => client.query<{ email: string }>("SELECT email FROM users"),
    );
    expect(narrow.rows).toEqual([{ email: "rls-owner-a@example.test" }]);
  });

  it("rejects forged workspace identifiers in URLs, objects and request payloads", async () => {
    const ownProfile = await profileGET(
      request("/api/stage/profile", { sessionToken: tokenB }),
    );
    expect(ownProfile.status).toBe(200);
    expect(await ownProfile.text()).not.toContain("rls-proof");

    const forgedSession = await readStagingWorkspace(runtime.pool, {
      ...sessionB,
      workspaceId: ownerA.workspaceId,
    });
    expect(forgedSession).toBeNull();

    const forgedIdInUrl = await decisionPOST(
      request(`/api/stage/profile/facts/${factAId}/decision`, {
        method: "POST",
        sessionToken: tokenB,
        csrf: true,
        body: { decision: "reject" },
      }),
      { params: Promise.resolve({ id: factAId }) },
    );
    expect(forgedIdInUrl.status).toBe(404);

    const forgedWorkspaceInBody = await factPOST(
      request("/api/stage/profile/facts", {
        method: "POST",
        sessionToken: tokenB,
        csrf: true,
        body: {
          type: "skill",
          key: "Forged owner",
          value: "Must not be written into workspace A",
          workspaceId: ownerA.workspaceId,
        },
      }),
    );
    expect(forgedWorkspaceInBody.status).toBe(422);

    const properB = await factPOST(
      request("/api/stage/profile/facts", {
        method: "POST",
        sessionToken: tokenB,
        csrf: true,
        body: { type: "skill", key: "Tenant B fact", value: "B only" },
      }),
    );
    expect(properB.status).toBe(201);

    const forgedOnboarding = await onboardingPUT(
      request("/api/stage/onboarding", {
        method: "PUT",
        sessionToken: tokenB,
        csrf: true,
        body: { currentStep: 3, workspaceId: ownerA.workspaceId },
      }),
    );
    expect(forgedOnboarding.status).toBe(422);

    const ownerAProfile = await profileGET(
      request("/api/stage/profile", { sessionToken: tokenA }),
    );
    const ownerAText = await ownerAProfile.text();
    expect(ownerAText).toContain("rls-proof");
    expect(ownerAText).not.toContain("Tenant B fact");
  });
});
