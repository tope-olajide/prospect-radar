import crypto from "node:crypto";
import type Database from "better-sqlite3";

export function createVerificationToken(sqlite: Database.Database, email: string, ttlMs = 3600000): string {
  const token = crypto.randomBytes(32).toString("hex");
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();
  sqlite.prepare("INSERT INTO verification_tokens (id, email, token_hash, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)").run(
    crypto.randomUUID(), email, hash, expiresAt
  );
  return token;
}

export function verifyToken(sqlite: Database.Database, token: string): string | null {
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  const row = sqlite.prepare("SELECT email, expires_at, used_at FROM verification_tokens WHERE token_hash = ?").get(hash) as any;
  if (!row || row.used_at) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;
  sqlite.prepare("UPDATE verification_tokens SET used_at = ? WHERE token_hash = ?").run(new Date().toISOString(), hash);
  return row.email;
}
