import type { Pool } from "pg";
import { withPostgresTransaction } from "@/db/postgres/pool";

export const AUTH_STATE_RETENTION_DAYS = 30;
export const BOX_OAUTH_STATE_RETENTION_DAYS = 1;

export interface AuthStateRetentionResult {
  sessions: number;
  authTokens: number;
  platformAdminSessions: number;
  boxOAuthStates: number;
}

/**
 * Remove expired authentication state that is past its retention window.
 * Row-level security policies allow these deletes only for rows that are
 * already expired beyond the window, and only the worker role holds DELETE
 * on these tables in production. Tokens and sessions are stored hashed, so
 * the removed rows contain no reversible credentials. Throttle keys are
 * already deleted by the login path; expired rows are cleaned here as well.
 */
export async function purgeExpiredAuthState(
  pool: Pool,
  now = new Date(),
): Promise<AuthStateRetentionResult> {
  return withPostgresTransaction(pool, null, async (client) => {
    const sessions = await client.query(
      `DELETE FROM sessions
        WHERE expires_at < $1::timestamptz - interval '30 days'`,
      [now],
    );
    const authTokens = await client.query(
      `DELETE FROM auth_tokens
        WHERE expires_at < $1::timestamptz - interval '30 days'`,
      [now],
    );
    const platformAdminSessions = await client.query(
      `DELETE FROM platform_admin_sessions
        WHERE expires_at < $1::timestamptz - interval '30 days'`,
      [now],
    );
    const boxOAuthStates = await client.query(
      `DELETE FROM box_oauth_states
        WHERE expires_at < $1::timestamptz - interval '1 day'
           OR (consumed_at IS NOT NULL
               AND consumed_at < $1::timestamptz - interval '1 day')`,
      [now],
    );
    return {
      sessions: sessions.rowCount ?? 0,
      authTokens: authTokens.rowCount ?? 0,
      platformAdminSessions: platformAdminSessions.rowCount ?? 0,
      boxOAuthStates: boxOAuthStates.rowCount ?? 0,
    };
  });
}
