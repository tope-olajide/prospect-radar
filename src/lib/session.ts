import crypto from "node:crypto";
import type Database from "better-sqlite3";

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function createSessionRecord(
  sqlite: Database.Database,
  workspaceId: string,
  ttlMs = 1000 * 60 * 60 * 24 * 7,
): { token: string; expiresAt: string } {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString();
  sqlite
    .prepare(
      "INSERT INTO sessions (id, workspace_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .run(crypto.randomUUID(), workspaceId, tokenHash, expiresAt, now.toISOString());
  return { token, expiresAt };
}

export function validateSessionRecord(
  sqlite: Database.Database,
  token: string,
  now = new Date(),
): { workspaceId: string } | null {
  const tokenHash = hashSessionToken(token);
  const row = sqlite
    .prepare("SELECT workspace_id, expires_at, revoked_at FROM sessions WHERE token_hash = ?")
    .get(tokenHash) as { workspace_id: string; expires_at: string; revoked_at: string | null } | undefined;
  if (!row || row.revoked_at) return null;
  if (new Date(row.expires_at).getTime() <= now.getTime()) return null;
  return { workspaceId: row.workspace_id };
}

export function revokeSessionRecord(sqlite: Database.Database, token: string): void {
  const tokenHash = hashSessionToken(token);
  sqlite
    .prepare("UPDATE sessions SET revoked_at = ? WHERE token_hash = ?")
    .run(new Date().toISOString(), tokenHash);
}
