import crypto from "node:crypto";
import { getDatabase } from "@/lib/db";
import { hashPassword } from "@/modules/auth";
import { DEV_SEED_DEFAULTS } from "@/lib/config";

/**
 * Read the owner username and password from server configuration.
 * Reject missing credentials and the development defaults in production.
 */
export function getProvisioningCredentials(): { username: string; password: string } {
  const username = process.env.PROSPECT_RADAR_SEED_USERNAME;
  const password = process.env.PROSPECT_RADAR_SEED_PASSWORD;
  if (!username || !password) {
    throw new Error("Missing provisioning credentials");
  }
  const nodeEnv = process.env.NODE_ENV ?? "development";
  if (nodeEnv === "production" && (username === DEV_SEED_DEFAULTS.username || password === DEV_SEED_DEFAULTS.password)) {
    throw new Error("Development default credentials are not allowed in production");
  }
  return { username, password };
}

async function provisionWithCredentials(username: string, password: string): Promise<{ created: boolean }> {
  const hash = await hashPassword(password);
  const { sqlite } = getDatabase();
  const existing = sqlite.prepare("SELECT 1 FROM owner_credentials WHERE username = ?").get(username);
  if (existing) {
    return { created: false };
  }
  const workspaceId = crypto.randomUUID();
  const insertTx = sqlite.transaction((wsId: string) => {
    sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run(wsId, "Owner", new Date().toISOString());
    sqlite
      .prepare(
        "INSERT INTO owner_credentials (id, workspace_id, username, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(crypto.randomUUID(), wsId, username, hash, new Date().toISOString());
  });
  try {
    insertTx(workspaceId);
  } catch (error) {
    const stillMissing = !sqlite.prepare("SELECT 1 FROM owner_credentials WHERE username = ?").get(username);
    if (stillMissing) {
      throw error;
    }
    return { created: false };
  }
  return { created: true };
}

/**
 * Explicit server-only provisioning command.
 * Hashes the password before opening the write transaction, then inserts the
 * workspace and credential inside one transaction. A concurrent unique-key
 * conflict is handled without leaving an orphan workspace. An existing
 * password is never replaced implicitly.
 */
export async function provisionOwner(): Promise<{ created: boolean }> {
  const { username, password } = getProvisioningCredentials();
  return provisionWithCredentials(username, password);
}

/**
 * Test-only fixture helper for browser tests.
 * Must not activate in production.
 */
export async function seedOwnerForTests(): Promise<{ created: boolean }> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Test fixture cannot activate in production");
  }
  if (process.env.PROSPECT_RADAR_TEST_SEED !== "1") {
    throw new Error("Test fixture is disabled");
  }
  return provisionWithCredentials(DEV_SEED_DEFAULTS.username, DEV_SEED_DEFAULTS.password);
}
