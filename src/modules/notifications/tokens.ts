import crypto from "node:crypto";
import type Database from "better-sqlite3";

export type TokenPurpose = "verification" | "unsubscribe";

export interface IssuedToken {
  token: string;
  tokenId: string;
  expiresAt: string;
}

export interface TokenRecord {
  tokenId: string;
  workspaceId: string;
  addressHash: string;
  purpose: TokenPurpose;
  expiresAt: string;
}

function tokenHash(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function createVerificationToken(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    addressHash: string;
    purpose?: TokenPurpose;
    ttlMs?: number;
    now?: Date;
  },
): string {
  return issueOpaqueToken(sqlite, input).token;
}

export function issueOpaqueToken(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    addressHash: string;
    purpose?: TokenPurpose;
    ttlMs?: number;
    now?: Date;
  },
): IssuedToken {
  const purpose = input.purpose ?? "verification";
  const now = input.now ?? new Date();
  const token = crypto.randomBytes(32).toString("hex");
  const tokenId = crypto.randomUUID();
  const ttlMs = input.ttlMs ?? (purpose === "verification" ? 60 * 60 * 1000 : 30 * 24 * 60 * 60 * 1000);
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString();
  sqlite
    .prepare(
      `INSERT INTO verification_tokens
        (id, workspace_id, address_hash, purpose, token_hash, expires_at, used_at, revoked_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?)`,
    )
    .run(tokenId, input.workspaceId, input.addressHash, purpose, tokenHash(token), expiresAt, now.toISOString());
  return { token, tokenId, expiresAt };
}

export function countRecentTokens(
  sqlite: Database.Database,
  workspaceId: string,
  addressHash: string,
  purpose: TokenPurpose,
  windowMs = 60 * 60 * 1000,
  now = new Date(),
): number {
  const since = new Date(now.getTime() - windowMs).toISOString();
  const row = sqlite
    .prepare(
      `SELECT COUNT(*) AS count FROM verification_tokens
       WHERE workspace_id = ? AND address_hash = ? AND purpose = ? AND created_at >= ?`,
    )
    .get(workspaceId, addressHash, purpose, since) as { count: number };
  return Number(row.count) || 0;
}

export function consumeVerificationToken(
  sqlite: Database.Database,
  token: string,
  now = new Date(),
): TokenRecord | null {
  const hash = tokenHash(token);
  const nowIso = now.toISOString();
  const consume = sqlite.transaction((): TokenRecord | null => {
    const row = sqlite
      .prepare(
        `SELECT id, workspace_id, address_hash, purpose, expires_at
         FROM verification_tokens
         WHERE token_hash = ? AND purpose = 'verification' AND used_at IS NULL AND revoked_at IS NULL`,
      )
      .get(hash) as
      | {
          id: string;
          workspace_id: string;
          address_hash: string;
          purpose: TokenPurpose;
          expires_at: string;
        }
      | undefined;
    if (!row || row.expires_at <= nowIso) return null;
    const updated = sqlite
      .prepare(
        `UPDATE verification_tokens SET used_at = ?
         WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ?`,
      )
      .run(nowIso, row.id, nowIso);
    if (updated.changes !== 1) return null;
    return {
      tokenId: row.id,
      workspaceId: row.workspace_id,
      addressHash: row.address_hash,
      purpose: row.purpose,
      expiresAt: row.expires_at,
    };
  });
  return consume.immediate();
}

export function findUnsubscribeToken(
  sqlite: Database.Database,
  token: string,
  now = new Date(),
): TokenRecord | null {
  const row = sqlite
    .prepare(
      `SELECT id, workspace_id, address_hash, purpose, expires_at
       FROM verification_tokens
       WHERE token_hash = ? AND purpose = 'unsubscribe' AND revoked_at IS NULL`,
    )
    .get(tokenHash(token)) as
    | {
        id: string;
        workspace_id: string;
        address_hash: string;
        purpose: TokenPurpose;
        expires_at: string;
      }
    | undefined;
  if (!row || row.expires_at <= now.toISOString()) return null;
  return {
    tokenId: row.id,
    workspaceId: row.workspace_id,
    addressHash: row.address_hash,
    purpose: row.purpose,
    expiresAt: row.expires_at,
  };
}

export function revokeTokensForAddress(
  sqlite: Database.Database,
  workspaceId: string,
  addressHash: string,
  purposes: TokenPurpose[] = ["verification", "unsubscribe"],
  now = new Date(),
): number {
  if (purposes.length === 0) return 0;
  const placeholders = purposes.map(() => "?").join(",");
  const result = sqlite
    .prepare(
      `UPDATE verification_tokens SET revoked_at = ?
       WHERE workspace_id = ? AND address_hash = ? AND revoked_at IS NULL AND purpose IN (${placeholders})`,
    )
    .run(now.toISOString(), workspaceId, addressHash, ...purposes);
  return result.changes;
}

export function verifyToken(sqlite: Database.Database, token: string, now = new Date()): TokenRecord | null {
  return consumeVerificationToken(sqlite, token, now);
}
