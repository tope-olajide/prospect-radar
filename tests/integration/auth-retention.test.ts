import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPostgresMigrations } from "@/db/postgres/migrations";
import { bootstrapStagingOwner } from "@/modules/auth/postgres";
import {
  AUTH_STATE_RETENTION_DAYS,
  BOX_OAUTH_STATE_RETENTION_DAYS,
  purgeExpiredAuthState,
} from "@/modules/auth/retention";
import {
  createIsolatedPostgres,
  createRuntimePostgresRole,
  TEST_DATABASE_URL,
  type IsolatedPostgres,
  type RuntimePostgresRole,
} from "./postgres-test-helpers";

const describePg = TEST_DATABASE_URL ? describe : describe.skip;

function hash(label: string) {
  return createHash("sha256").update(`${label}-${randomUUID()}`).digest("hex");
}

describePg("Expired authentication state retention cleanup", () => {
  let isolated: IsolatedPostgres;
  let runtime: RuntimePostgresRole;
  let userId: string;
  let workspaceId: string;
  let adminUserId: string;
  let oldSessionId: string;
  let recentSessionId: string;
  let oldTokenId: string;
  let recentTokenId: string;
  let oldAdminSessionId: string;
  let recentAdminSessionId: string;
  let oldStateId: string;
  let expiredRecentStateId: string;
  let consumedOldStateId: string;
  let consumedRecentStateId: string;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await runPostgresMigrations(isolated.pool);
    runtime = await createRuntimePostgresRole(isolated);

    const email = `retention-${randomUUID()}@example.test`;
    await bootstrapStagingOwner(isolated.pool, {
      email,
      password: "Retention-horse-battery-91",
      workspaceName: "Retention fixture",
    });
    const owner = await isolated.pool.query<{ id: string }>(
      "SELECT id FROM users WHERE lower(email) = lower($1)",
      [email],
    );
    userId = owner.rows[0]!.id;
    const workspace = await isolated.pool.query<{ workspace_id: string }>(
      "SELECT workspace_id FROM workspace_memberships WHERE user_id = $1",
      [userId],
    );
    workspaceId = workspace.rows[0]!.workspace_id;

    const insertSession = async (createdDaysAgo: number, expiredDaysAgo: number) => {
      const result = await isolated.pool.query<{ id: string }>(
        `INSERT INTO sessions
           (user_id, workspace_id, token_hash, created_at, expires_at)
         VALUES ($1, $2, $3,
                 now() - make_interval(days => $4),
                 now() - make_interval(days => $5))
         RETURNING id`,
        [userId, workspaceId, hash("session"), createdDaysAgo, expiredDaysAgo],
      );
      return result.rows[0]!.id;
    };
    oldSessionId = await insertSession(45, 40);
    recentSessionId = await insertSession(15, 10);

    const insertToken = async (createdDaysAgo: number, expiredDaysAgo: number) => {
      const result = await isolated.pool.query<{ id: string }>(
        `INSERT INTO auth_tokens
           (user_id, purpose, token_hash, created_at, expires_at)
         VALUES ($1, 'verify_email', $2,
                 now() - make_interval(days => $3),
                 now() - make_interval(days => $4))
         RETURNING id`,
        [userId, hash("token"), createdDaysAgo, expiredDaysAgo],
      );
      return result.rows[0]!.id;
    };
    oldTokenId = await insertToken(45, 40);
    recentTokenId = await insertToken(15, 10);

    const admin = await isolated.pool.query<{ id: string }>(
      `INSERT INTO platform_admin_users (email, password_hash, role)
       VALUES ($1, 'not-a-real-hash', 'platform_owner') RETURNING id`,
      [`admin-${randomUUID()}@example.test`],
    );
    adminUserId = admin.rows[0]!.id;
    const insertAdminSession = async (
      createdDaysAgo: number,
      expiredDaysAgo: number,
    ) => {
      const result = await isolated.pool.query<{ id: string }>(
        `INSERT INTO platform_admin_sessions
           (admin_user_id, token_hash, created_at, expires_at)
         VALUES ($1, $2,
                 now() - make_interval(days => $3),
                 now() - make_interval(days => $4))
         RETURNING id`,
        [adminUserId, hash("admin-session"), createdDaysAgo, expiredDaysAgo],
      );
      return result.rows[0]!.id;
    };
    oldAdminSessionId = await insertAdminSession(45, 40);
    recentAdminSessionId = await insertAdminSession(15, 10);

    const insertState = async (input: {
      id?: string;
      createdHoursAgo: number;
      expiresHoursFromNow: number;
      consumedHoursAgo?: number | null;
    }) => {
      const id = input.id ?? randomUUID();
      await isolated.pool.query(
        `INSERT INTO box_oauth_states
           (id, workspace_id, user_id, state_hash, encrypted_code_verifier,
            token_key_id, redirect_uri, scopes_json, expires_at, consumed_at, created_at)
         VALUES ($1, $2, $3, $4, 'ciphertext', 'active',
                 'http://localhost/api/stage/box/callback', '[]'::jsonb,
                 now() + make_interval(hours => $5),
                 CASE WHEN $6::int IS NULL THEN NULL
                      ELSE now() - make_interval(hours => $6::int) END,
                 now() - make_interval(hours => $7))`,
        [
          id,
          workspaceId,
          userId,
          hash("state"),
          input.expiresHoursFromNow,
          input.consumedHoursAgo ?? null,
          input.createdHoursAgo,
        ],
      );
      return id;
    };
    oldStateId = await insertState({
      createdHoursAgo: 96,
      expiresHoursFromNow: -72,
    });
    expiredRecentStateId = await insertState({
      createdHoursAgo: 48,
      expiresHoursFromNow: -12,
    });
    consumedOldStateId = await insertState({
      createdHoursAgo: 120,
      expiresHoursFromNow: 24,
      consumedHoursAgo: 72,
    });
    consumedRecentStateId = await insertState({
      createdHoursAgo: 5,
      expiresHoursFromNow: 24,
      consumedHoursAgo: 2,
    });
  });

  afterAll(async () => {
    if (runtime) await runtime.teardown();
    if (isolated) await isolated.teardown();
  });

  it("deletes only expired rows past their retention window through the RLS policy", async () => {
    expect(AUTH_STATE_RETENTION_DAYS).toBe(30);
    expect(BOX_OAUTH_STATE_RETENTION_DAYS).toBe(1);

    // The non-owner runtime role has no RLS bypass, so this proves the narrow
    // DELETE policies permit only the rows already past their window.
    const result = await purgeExpiredAuthState(runtime.pool);
    expect(result).toEqual({
      sessions: 1,
      authTokens: 1,
      platformAdminSessions: 1,
      boxOAuthStates: 2,
    });

    const remainingSessions = await isolated.pool.query<{ id: string }>(
      "SELECT id FROM sessions WHERE id = ANY($1::uuid[]) ORDER BY id",
      [[oldSessionId, recentSessionId]],
    );
    expect(remainingSessions.rows.map((row) => row.id)).toEqual([recentSessionId]);

    const remainingTokens = await isolated.pool.query<{ id: string }>(
      "SELECT id FROM auth_tokens WHERE id = ANY($1::uuid[]) ORDER BY id",
      [[oldTokenId, recentTokenId]],
    );
    expect(remainingTokens.rows.map((row) => row.id)).toEqual([recentTokenId]);

    const remainingAdminSessions = await isolated.pool.query<{ id: string }>(
      "SELECT id FROM platform_admin_sessions WHERE id = ANY($1::uuid[]) ORDER BY id",
      [[oldAdminSessionId, recentAdminSessionId]],
    );
    expect(remainingAdminSessions.rows.map((row) => row.id)).toEqual([
      recentAdminSessionId,
    ]);

    const remainingStates = await isolated.pool.query<{ id: string }>(
      "SELECT id FROM box_oauth_states WHERE id = ANY($1::uuid[]) ORDER BY id",
      [[oldStateId, expiredRecentStateId, consumedOldStateId, consumedRecentStateId]],
    );
    expect(remainingStates.rows.map((row) => row.id).sort()).toEqual(
      [expiredRecentStateId, consumedRecentStateId].sort(),
    );

    const second = await purgeExpiredAuthState(runtime.pool);
    expect(second).toEqual({
      sessions: 0,
      authTokens: 0,
      platformAdminSessions: 0,
      boxOAuthStates: 0,
    });
  });
});
