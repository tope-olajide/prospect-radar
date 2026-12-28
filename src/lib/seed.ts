import crypto from "node:crypto";
import { getDatabase } from "@/lib/db";
import { hashPassword } from "@/modules/auth";
import Database from "better-sqlite3";
import { DEV_SEED_DEFAULTS } from "@/lib/config";

/**
 * Read the owner username and password from server configuration.
 * Reject missing credentials and the development defaults in production.
 * In production, only the exact default password "secret" is rejected;
 * username "owner" with a strong non-default password is allowed.
 */
export function getProvisioningCredentials(): { username: string; password: string } {
  const username = process.env.PROSPECT_RADAR_SEED_USERNAME;
  const password = process.env.PROSPECT_RADAR_SEED_PASSWORD;
  if (!username || !password) {
    throw new Error("Missing provisioning credentials");
  }
  const nodeEnv = process.env.NODE_ENV ?? "development";
  if (nodeEnv === "production" && password === DEV_SEED_DEFAULTS.password) {
    throw new Error("Development default credentials are not allowed in production");
  }
  return { username, password };
}

/**
 * Upsert owner credentials: if an owner_credentials row exists for the username,
 * update the password_hash; otherwise insert a new row with a workspace.
 * The workspace is preserved when updating; a new workspace is created only
 * when there is no existing credential for the given username.
 * Returns { updated: boolean, created: boolean }.
 */
export async function upsertOwnerCredentials(username: string, password: string): Promise<{ updated: boolean; created: boolean }> {
  const hash = await hashPassword(password);
  const { sqlite } = getDatabase();
  const existing = sqlite.prepare("SELECT 1 FROM owner_credentials WHERE username = ?").get(username);
  if (existing) {
    sqlite.prepare("UPDATE owner_credentials SET password_hash = ? WHERE username = ?").run(hash, username);
    return { updated: true, created: false };
  }
  const workspaceId = crypto.randomUUID();
  const insertTx = sqlite.transaction((wsId: string) => {
    sqlite.prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)").run(wsId, "Owner", new Date().toISOString());
    sqlite.prepare("INSERT INTO profiles (id, workspace_id, timezone, updated_at) VALUES (?, ?, ?, ?)").run(wsId, wsId, "UTC", new Date().toISOString());
    sqlite.prepare(
      "INSERT INTO owner_credentials (id, workspace_id, username, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
    ).run(crypto.randomUUID(), wsId, username, hash, new Date().toISOString());
  });
  try {
    insertTx(workspaceId);
  } catch {
    return { updated: false, created: false };
  }
  return { updated: false, created: true };
}

/**
 * Re-read owner credentials after a rotation; return the workspaceId and hash.
 */
export function readOwnerCredential(sqlite: Database.Database, username: string): { workspaceId: string; passwordHash: string } | null {
  const row = sqlite.prepare("SELECT workspace_id, password_hash FROM owner_credentials WHERE username = ?").get(username) as { workspace_id: string; password_hash: string } | undefined;
  if (!row) return null;
  return { workspaceId: row.workspace_id, passwordHash: row.password_hash };
}

/**
 * Revoke all existing session tokens for the given workspace.
 * Used during credential rotation so previously issued sessions become invalid.
 */
export function revokeAllSessionsForWorkspace(sqlite: Database.Database, workspaceId: string): void {
  sqlite.prepare("UPDATE sessions SET revoked_at = ? WHERE workspace_id = ? AND revoked_at IS NULL").run(new Date().toISOString(), workspaceId);
}

/**
 * Explicit server-only provisioning command.
 * Hashes the password before opening the write transaction, then inserts the
 * workspace and credential inside one transaction. A concurrent unique-key
 * conflict is handled without leaving an orphan workspace. An existing
 * password is never replaced implicitly (use upsertOwnerCredentials for rotation).
 */
export async function provisionOwner(): Promise<{ created: boolean }> {
  const { username, password } = getProvisioningCredentials();
  const hash = await hashPassword(password);
  const { sqlite } = getDatabase();
  const existing = sqlite.prepare("SELECT 1 FROM owner_credentials WHERE username = ?").get(username);
  if (existing) {
    return { created: false };
  }
  const workspaceId = crypto.randomUUID();
  const insertTx = sqlite.transaction((wsId: string) => {
    sqlite.prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)").run(wsId, "Owner", new Date().toISOString());
    sqlite.prepare("INSERT INTO profiles (id, workspace_id, timezone, updated_at) VALUES (?, ?, ?, ?)").run(wsId, wsId, "UTC", new Date().toISOString());
    sqlite.prepare(
      "INSERT INTO owner_credentials (id, workspace_id, username, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
    ).run(crypto.randomUUID(), wsId, username, hash, new Date().toISOString());
  });
  try {
    insertTx(workspaceId);
  } catch {
    return { created: false };
  }
  return { created: true };
}

/**
 * Test-only fixture helper for browser tests.
 * Must not activate in production. Uses DEV_SEED_DEFAULTS directly
 * (bypasses getProvisioningCredentials which reads from env vars).
 */
export async function seedOwnerForTests(): Promise<{ created: boolean }> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Test fixture cannot activate in production");
  }
  if (process.env.PROSPECT_RADAR_TEST_SEED !== "1") {
    throw new Error("Test fixture is disabled");
  }
  // Directly use DEV_SEED_DEFAULTS; do NOT go through getProvisioningCredentials()
  // which requires PROSPECT_RADAR_SEED_USERNAME/PASSWORD env vars set by callers.
  return upsertOwnerCredentials(DEV_SEED_DEFAULTS.username, DEV_SEED_DEFAULTS.password);
}

/**
 * Secure credential-rotation command for an existing owner.
 * Updates the password_hash in-place, preserves the workspace and all data,
 * and revokes all previously issued session tokens so default-account sessions
 * cannot access production after rotation.
 */
export async function rotateOwnerCredentials(newPassword: string): Promise<{ updated: boolean; workspaceId: string }> {
  const { username } = DEV_SEED_DEFAULTS;
  const { sqlite } = getDatabase();
  const credential = readOwnerCredential(sqlite, username);
  if (!credential) {
    throw new Error("No owner credential found for username: " + username);
  }
  const result = await upsertOwnerCredentials(username, newPassword);
  if (!result.updated) {
    throw new Error("Failed to update owner credentials");
  }
  // Revoke all sessions for this workspace so old tokens become invalid
  revokeAllSessionsForWorkspace(sqlite, credential.workspaceId);
  return { updated: true, workspaceId: credential.workspaceId };
}
