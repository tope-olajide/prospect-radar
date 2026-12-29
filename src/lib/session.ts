import crypto from "node:crypto";
import { TRUSTED_PROXY } from "@/lib/config";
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

export function getCookieValue(request: Request, name: string): string | null {
  const cookie = request.headers.get("cookie");
  if (!cookie) return null;
  for (const part of cookie.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const index = trimmed.indexOf("=");
    if (index === -1) continue;
    if (trimmed.slice(0, index).trim() === name) {
      return trimmed.slice(index + 1);
    }
  }
  return null;
}

export function getSessionWorkspace(request: Request, sqlite: Database.Database): { workspaceId: string } | null {
  const token = getCookieValue(request, "pr_session");
  if (!token) return null;
  return validateSessionRecord(sqlite, token);
}

export function sessionCookieOptions(request: Request): {
  httpOnly: boolean;
  sameSite: "lax";
  path: string;
  secure: boolean;
} {
  const forwardedProto = request.headers.get("x-forwarded-proto");
  const secure =
    request.url.startsWith("https://") ||
    forwardedProto === "https" ||
    (forwardedProto ?? "").split(",").map((v) => v.trim()).includes("https");
  return {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure,
  };
}

export function validateSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const hosts = new Set<string>();
  try { hosts.add(new URL(request.url).host); } catch {}
  if (TRUSTED_PROXY) {
    const forwarded = request.headers.get("x-forwarded-host");
    if (forwarded) {
      for (const h of forwarded.split(",")) hosts.add(h.trim());
    }
  }
  return hosts.has(originHost);
}

export function validateMutationCsrf(request: Request): boolean {
  if (!validateSameOrigin(request)) return false;
  const expected = getCookieValue(request, "pr_csrf");
  const provided = request.headers.get("x-csrf-token");
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function getClientIp(request: Request): string {
  if (!TRUSTED_PROXY) return "unknown";
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip") ?? "unknown";
}
