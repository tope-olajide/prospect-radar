import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { decryptSensitive } from "@/modules/notifications/address";

const dataDir = path.resolve(".playwright-data");
const dbPath = path.join(dataDir, "prospect-radar.sqlite");

function withDatabase<T>(run: (sqlite: Database.Database) => T): T {
  const sqlite = new Database(dbPath);
  try {
    return run(sqlite);
  } finally {
    sqlite.close();
  }
}

export function ownerWorkspaceId(): string {
  return withDatabase((sqlite) => {
    const row = sqlite.prepare("SELECT workspace_id FROM owner_credentials LIMIT 1").get() as
      | { workspace_id: string }
      | undefined;
    if (!row) throw new Error("The seeded owner workspace is missing.");
    return row.workspace_id;
  });
}

export function resetNotificationData(): void {
  withDatabase((sqlite) => {
    sqlite.transaction(() => {
      sqlite.exec("DELETE FROM notification_webhook_events;");
      sqlite.exec("DELETE FROM notification_outbox_items;");
      sqlite.exec("DELETE FROM notification_outbox;");
      sqlite.exec("DELETE FROM notification_items;");
      sqlite.exec("DELETE FROM verification_tokens;");
      sqlite.exec("DELETE FROM notification_settings;");
    })();
  });
}

export function latestVerificationToken(): string {
  return withDatabase((sqlite) => {
    const row = sqlite
      .prepare("SELECT payload_encrypted FROM notification_outbox WHERE purpose = 'verification' ORDER BY created_at DESC LIMIT 1")
      .get() as { payload_encrypted?: string } | undefined;
    if (!row?.payload_encrypted) throw new Error("No verification email was queued.");
    const key = fs.readFileSync(path.join(dataDir, ".notification-key"));
    const payload = JSON.parse(decryptSensitive(row.payload_encrypted, key)) as { token?: string };
    if (!payload.token) throw new Error("The verification payload did not contain a token.");
    return payload.token;
  });
}

export function markOwnerVerifiedAndConsented(): void {
  const workspaceId = ownerWorkspaceId();
  withDatabase((sqlite) => {
    sqlite
      .prepare(
        `UPDATE notification_settings
         SET address_status = 'verified', verified_at = ?, consent = 1, consent_at = ?, updated_at = ?
         WHERE workspace_id = ?`,
      )
      .run(new Date().toISOString(), new Date().toISOString(), new Date().toISOString(), workspaceId);
  });
}

export function createUnsubscribeToken(): { token: string; workspaceId: string } {
  const workspaceId = ownerWorkspaceId();
  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  withDatabase((sqlite) => {
    const settings = sqlite
      .prepare("SELECT address_hash FROM notification_settings WHERE workspace_id = ?")
      .get(workspaceId) as { address_hash?: string } | undefined;
    if (!settings?.address_hash) throw new Error("The owner email address has not been saved.");
    sqlite
      .prepare(
        `INSERT INTO verification_tokens
          (id, workspace_id, address_hash, purpose, token_hash, expires_at, created_at)
         VALUES (?, ?, ?, 'unsubscribe', ?, ?, ?)`,
      )
      .run(
        `unsubscribe-${crypto.randomUUID()}`,
        workspaceId,
        settings.address_hash,
        tokenHash,
        new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        new Date().toISOString(),
      );
  });
  return { token, workspaceId };
}

export function ownerConsent(workspaceId: string): boolean {
  return withDatabase((sqlite) => {
    const row = sqlite
      .prepare("SELECT consent FROM notification_settings WHERE workspace_id = ?")
      .get(workspaceId) as { consent?: number } | undefined;
    return Boolean(row?.consent);
  });
}
