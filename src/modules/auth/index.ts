import { z } from "zod";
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

const THROTTLE_MAX_ATTEMPTS = 5;
const THROTTLE_WINDOW_MS = 15 * 60 * 1000;

export function isThrottled(sqlite: Database.Database, key: string, now = Date.now()): boolean {
  sqlite.prepare("DELETE FROM login_throttle WHERE reset_at <= ?").run(new Date(now).toISOString());
  const row = sqlite
    .prepare("SELECT count, reset_at FROM login_throttle WHERE key = ?")
    .get(key) as { count: number; reset_at: string } | undefined;
  if (!row) return false;
  if (new Date(row.reset_at).getTime() <= now) return false;
  return row.count >= THROTTLE_MAX_ATTEMPTS;
}

export function recordLoginFailure(sqlite: Database.Database, key: string, now = Date.now()): void {
  const resetAt = new Date(now + THROTTLE_WINDOW_MS).toISOString();
  const tx = sqlite.transaction(() => {
    const existing = sqlite
      .prepare("SELECT count, reset_at FROM login_throttle WHERE key = ?")
      .get(key) as { count: number; reset_at: string } | undefined;
    if (!existing || new Date(existing.reset_at).getTime() <= now) {
      sqlite.prepare("DELETE FROM login_throttle WHERE key = ?").run(key);
      sqlite.prepare("INSERT INTO login_throttle (id, key, count, reset_at) VALUES (?, ?, 1, ?)").run(crypto.randomUUID(), key, resetAt);
    } else {
      sqlite.prepare("UPDATE login_throttle SET count = count + 1 WHERE key = ?").run(key);
    }
  });
  tx();
}

export function clearLoginFailures(sqlite: Database.Database, key: string): void {
  sqlite.prepare("DELETE FROM login_throttle WHERE key = ?").run(key);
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
  if (isThrottled(sqlite, throttleKey)) return null;
  if (isDevelopmentDefaultCredential(username, password)) return null;
  const credential = findOwnerCredential(sqlite, username);
  if (!credential) {
    recordLoginFailure(sqlite, throttleKey);
    return null;
  }
  const ok = await verifyPassword(password, credential.passwordHash);
  if (!ok) {
    recordLoginFailure(sqlite, throttleKey);
    return null;
  }
  clearLoginFailures(sqlite, throttleKey);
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

export const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
  csrfToken: z.string().min(1),
});

export const onboardingSchema = z.object({
  summary: z.string().optional(),
  trackType: z.enum(["career", "client", "project", "growth"]).optional(),
  preferences: z.record(z.string(), z.unknown()).optional(),
});

export function validateMutationRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host !== new URL(request.url).host) return false;
    } catch {
      return false;
    }
  }
  return true;
}
