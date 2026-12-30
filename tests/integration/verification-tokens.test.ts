import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { openDatabase, closeDatabase } from "@/db/client";
import { decryptSensitive } from "@/modules/notifications/address";
import { getNotificationSettings, NotificationValidationError } from "@/modules/notifications/settings";
import {
  confirmVerificationEmail,
  requestVerificationEmail,
} from "@/modules/notifications/service";
import { getOutbox } from "@/modules/notifications/outbox";
import { seedNotificationWorkspace, NOTIFICATION_NOW } from "../helpers/notifications";

function verificationToken(sqlite: Database.Database, outboxId: string): string {
  const outbox = getOutbox(sqlite, outboxId);
  if (!outbox) throw new Error("Missing verification outbox");
  const payload = JSON.parse(decryptSensitive(outbox.payloadEncrypted)) as { token: string };
  return payload.token;
}

describe("verification tokens", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-vt-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
  });
  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("stores only a hash and consumes a verification token once", () => {
    seedNotificationWorkspace(sqlite, { verified: false, consent: false });
    const requested = requestVerificationEmail(sqlite, "w1", "owner@example.com", NOTIFICATION_NOW);
    const token = verificationToken(sqlite, requested.outboxId);
    const stored = sqlite
      .prepare("SELECT token_hash FROM verification_tokens WHERE workspace_id = ?")
      .get("w1") as { token_hash: string };
    expect(stored.token_hash).not.toBe(token);
    expect(stored.token_hash).toHaveLength(64);

    const verified = confirmVerificationEmail(sqlite, token, NOTIFICATION_NOW);
    expect(verified.addressStatus).toBe("verified");
    expect(verified.consent).toBe(false);
    expect(verified.consentAt).toBeNull();
    expect(() => confirmVerificationEmail(sqlite, token, NOTIFICATION_NOW)).toThrow(NotificationValidationError);
  });

  it("rejects expired and replay tokens", () => {
    seedNotificationWorkspace(sqlite, { verified: false, consent: false });
    const requested = requestVerificationEmail(sqlite, "w1", "owner@example.com", NOTIFICATION_NOW);
    const token = verificationToken(sqlite, requested.outboxId);
    const later = new Date(NOTIFICATION_NOW.getTime() + 61 * 60 * 1000);
    expect(() => confirmVerificationEmail(sqlite, token, later)).toThrow(NotificationValidationError);
    expect(() => confirmVerificationEmail(sqlite, "not-a-token", NOTIFICATION_NOW)).toThrow(NotificationValidationError);
  });

  it("rate limits verification requests by workspace and address", () => {
    seedNotificationWorkspace(sqlite, { verified: false, consent: false });
    for (let index = 0; index < 5; index += 1) {
      requestVerificationEmail(sqlite, "w1", "owner@example.com", NOTIFICATION_NOW);
    }
    expect(() => requestVerificationEmail(sqlite, "w1", "owner@example.com", NOTIFICATION_NOW)).toThrow(
      /Too many verification requests/,
    );
  });

  it("invalidates the old verification when the address changes", () => {
    seedNotificationWorkspace(sqlite, { verified: false, consent: false });
    const first = requestVerificationEmail(sqlite, "w1", "owner@example.com", NOTIFICATION_NOW);
    const oldToken = verificationToken(sqlite, first.outboxId);
    confirmVerificationEmail(sqlite, oldToken, NOTIFICATION_NOW);
    expect(getNotificationSettings(sqlite, "w1").addressStatus).toBe("verified");

    const changed = requestVerificationEmail(sqlite, "w1", "new-owner@example.com", NOTIFICATION_NOW);
    const settings = getNotificationSettings(sqlite, "w1");
    expect(changed.addressChanged).toBe(true);
    expect(settings.addressStatus).toBe("pending");
    expect(settings.consent).toBe(false);
    expect(settings.addressHash).not.toBe(first.settings.addressHash);
    expect(() => confirmVerificationEmail(sqlite, oldToken, NOTIFICATION_NOW)).toThrow(NotificationValidationError);
  });

  it("allows only one of two confirmations to consume the token", () => {
    seedNotificationWorkspace(sqlite, { verified: false, consent: false });
    const requested = requestVerificationEmail(sqlite, "w1", "owner@example.com", NOTIFICATION_NOW);
    const token = verificationToken(sqlite, requested.outboxId);
    let success = 0;
    let failure = 0;
    for (let index = 0; index < 2; index += 1) {
      try {
        confirmVerificationEmail(sqlite, token, NOTIFICATION_NOW);
        success += 1;
      } catch {
        failure += 1;
      }
    }
    expect(success).toBe(1);
    expect(failure).toBe(1);
  });

  it("does not enable alerts when verification succeeds", () => {
    seedNotificationWorkspace(sqlite, { verified: false, consent: false });
    const requested = requestVerificationEmail(sqlite, "w1", "owner@example.com", NOTIFICATION_NOW);
    const verified = confirmVerificationEmail(sqlite, verificationToken(sqlite, requested.outboxId), NOTIFICATION_NOW);
    expect(verified.addressStatus).toBe("verified");
    expect(verified.consent).toBe(false);
    expect(verified.consentAt).toBeNull();
  });
});
