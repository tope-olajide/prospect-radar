import crypto from "node:crypto";
import { getDatabase } from "@/lib/db";
import { hashPassword } from "@/modules/auth";

export async function seedOwner() {
  const { sqlite } = getDatabase();
  const username = process.env.PROSPECT_RADAR_SEED_USERNAME ?? "owner";
  const password = process.env.PROSPECT_RADAR_SEED_PASSWORD ?? "secret";
  const existing = sqlite.prepare("SELECT 1 FROM owner_credentials WHERE username = ?").get(username);
  if (existing) return;
  const workspaceId = crypto.randomUUID();
  sqlite.prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)").run(workspaceId, "Owner", new Date().toISOString());
  const hash = await hashPassword(password);
  sqlite.prepare("INSERT INTO owner_credentials (id, workspace_id, username, password_hash, created_at) VALUES (?, ?, ?, ?, ?)").run(
    crypto.randomUUID(),
    workspaceId,
    username,
    hash,
    new Date().toISOString(),
  );
}
