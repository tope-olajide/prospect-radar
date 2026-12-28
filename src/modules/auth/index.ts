import crypto from "node:crypto";
import { scrypt, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type Database from "better-sqlite3";
import { createSessionRecord, validateSessionRecord, revokeSessionRecord } from "@/lib/session";
import { DEV_SEED_DEFAULTS } from "@/lib/config";

const scryptAsync = promisify(scrypt);

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${salt}:${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  const storedBuffer = Buffer.from(hash, "hex");
  if (storedBuffer.length !== derived.length) return false;
  return timingSafeEqual(storedBuffer, derived);
}

export function createOwnerCredential(
  sqlite: Database.Database,
  workspaceId: string,
  username: string,
  passwordHash: string,
): void {
  sqlite
    .prepare(
      "INSERT INTO owner_credentials (id, workspace_id, username, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .run(crypto.randomUUID(), workspaceId, username, passwordHash, new Date().toISOString());
}

export function findOwnerCredential(
  sqlite: Database.Database,
  username: string,
): { workspaceId: string; passwordHash: string } | null {
  const row = sqlite
    .prepare("SELECT workspace_id, password_hash FROM owner_credentials WHERE username = ?")
    .get(username) as { workspace_id: string; password_hash: string } | undefined;
  if (!row) return null;
  return { workspaceId: row.workspace_id, passwordHash: row.password_hash };
}

const throttleState = new Map<string, { count: number; resetAt: number }>();

export function isThrottled(key: string, now = Date.now()): boolean {
  const state = throttleState.get(key);
  if (!state) return false;
  if (now > state.resetAt) {
    throttleState.delete(key);
    return false;
  }
  return state.count >= 5;
}

export function recordLoginFailure(key: string, now = Date.now()): void {
  const state = throttleState.get(key);
  if (!state || now > state.resetAt) {
    throttleState.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
  } else {
    state.count += 1;
  }
}

export function clearLoginFailures(key: string): void {
  throttleState.delete(key);
}

/**
 * In production, reject the known development default password "secret".
 * Allow username "owner" with a strong, non-default password.
 */
export function isDevelopmentDefaultCredential(username: string, password: string): boolean {
  const nodeEnv = process.env.NODE_ENV ?? "development";
  if (nodeEnv !== "production") return false;
  // Only reject the exact default password; allow username "owner" with a strong password
  return password === DEV_SEED_DEFAULTS.password;
}

export async function authenticateOwner(
  sqlite: Database.Database,
  username: string,
  password: string,
  throttleKey: string,
): Promise<{ workspaceId: string; token: string } | null> {
  if (isThrottled(throttleKey)) return null;
  if (isDevelopmentDefaultCredential(username, password)) return null;
  const credential = findOwnerCredential(sqlite, username);
  if (!credential) {
    recordLoginFailure(throttleKey);
    return null;
  }
  const ok = await verifyPassword(password, credential.passwordHash);
  if (!ok) {
    recordLoginFailure(throttleKey);
    return null;
  }
  clearLoginFailures(throttleKey);
  const { token } = createSessionRecord(sqlite, credential.workspaceId);
  return { workspaceId: credential.workspaceId, token };
}

export function validateSession(sqlite: Database.Database, token: string) {
  return validateSessionRecord(sqlite, token);
}

export function revokeSession(sqlite: Database.Database, token: string): void {
  revokeSessionRecord(sqlite, token);
}

export function generateCsrfToken(): string {
  return crypto.randomBytes(16).toString("hex");
}

export function validateCsrfToken(token: string, expected: string): boolean {
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
