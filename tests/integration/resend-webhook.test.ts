import crypto from "node:crypto";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { openDatabase, closeDatabase } from "@/db/client";
import { queueEligibleAlert, listOutbox, getOutbox } from "@/modules/notifications/outbox";
import { getNotificationSettings } from "@/modules/notifications/settings";
import {
  ingestResendWebhookEvent,
  parseResendWebhookEvent,
  verifyResendWebhookSignature,
} from "@/modules/resend/webhook";
import { seedNotificationWorkspace, seedOpportunity, NOTIFICATION_NOW } from "../helpers/notifications";

function signedRequest(event: { id: string; type: string; emailId: string; createdAt: string }) {
  const secret = `whsec_${Buffer.from("test-webhook-secret").toString("base64")}`;
  const rawBody = JSON.stringify({
    type: event.type,
    created_at: event.createdAt,
    data: { email_id: event.emailId },
  });
  const timestamp = Math.floor(NOTIFICATION_NOW.getTime() / 1000);
  const signature = crypto
    .createHmac("sha256", Buffer.from(secret.slice("whsec_".length), "base64"))
    .update(`${event.id}.${timestamp}.${rawBody}`)
    .digest("base64");
  const headers = new Headers({
    "svix-id": event.id,
    "svix-timestamp": String(timestamp),
    "svix-signature": `v1,${signature}`,
  });
  return { secret, rawBody, headers };
}

describe("resend webhook", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-hook-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
  });
  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("verifies a signed raw body and rejects invalid signatures", () => {
    const signed = signedRequest({
      id: "evt_1",
      type: "email.delivered",
      emailId: "re_1",
      createdAt: "2026-01-15T12:01:00.000Z",
    });
    const valid = verifyResendWebhookSignature({
      rawBody: signed.rawBody,
      headers: signed.headers,
      secret: signed.secret,
      now: NOTIFICATION_NOW,
    });
    expect(valid).toEqual({ ok: true, eventId: "evt_1" });
    const invalid = verifyResendWebhookSignature({
      rawBody: signed.rawBody,
      headers: signed.headers,
      secret: `whsec_${Buffer.from("different-secret").toString("base64")}`,
      now: NOTIFICATION_NOW,
    });
    expect(invalid.ok).toBe(false);
    const parsed = parseResendWebhookEvent(signed.rawBody, "evt_1");
    expect(parsed).toMatchObject({ id: "evt_1", type: "email.delivered", emailId: "re_1" });
  });

  it("deduplicates provider event IDs and preserves an advanced delivery state", () => {
    const seeded = seedNotificationWorkspace(sqlite);
    seedOpportunity(sqlite, { workspaceId: seeded.workspaceId, trackIds: seeded.trackIds });
    const queued = queueEligibleAlert(sqlite, { workspaceId: "w1", opportunityId: "opp-1", now: NOTIFICATION_NOW });
    if (!queued.outboxId) throw new Error("No alert outbox");
    sqlite
      .prepare("UPDATE notification_outbox SET provider_message_id = 're_1', status = 'accepted' WHERE id = ?")
      .run(queued.outboxId);

    const delivered = {
      id: "evt_delivered",
      type: "email.delivered",
      occurredAt: "2026-01-15T12:02:00.000Z",
      emailId: "re_1",
    };
    expect(ingestResendWebhookEvent(sqlite, delivered, "hash-1", NOTIFICATION_NOW)).toMatchObject({
      outcome: "applied",
      status: "delivered",
    });
    expect(ingestResendWebhookEvent(sqlite, delivered, "hash-1", NOTIFICATION_NOW).outcome).toBe("duplicate");

    const older = { ...delivered, id: "evt_sent", type: "email.sent", occurredAt: "2026-01-15T12:01:00.000Z" };
    expect(ingestResendWebhookEvent(sqlite, older, "hash-2", NOTIFICATION_NOW).outcome).toBe("ignored_older");
    expect(getOutbox(sqlite, queued.outboxId)!.status).toBe("delivered");
  });

  it("suppresses an address and cancels pending alerts after a bounce", () => {
    const seeded = seedNotificationWorkspace(sqlite);
    seedOpportunity(sqlite, { workspaceId: seeded.workspaceId, trackIds: seeded.trackIds });
    const first = queueEligibleAlert(sqlite, { workspaceId: "w1", opportunityId: "opp-1", now: NOTIFICATION_NOW });
    if (!first.outboxId) throw new Error("No alert outbox");
    sqlite
      .prepare("UPDATE notification_outbox SET provider_message_id = 're_1', status = 'accepted' WHERE id = ?")
      .run(first.outboxId);
    seedOpportunity(sqlite, {
      workspaceId: seeded.workspaceId,
      opportunityId: "opp-2",
      trackIds: seeded.trackIds,
    });
    const pending = queueEligibleAlert(sqlite, { workspaceId: "w1", opportunityId: "opp-2", now: NOTIFICATION_NOW });
    if (!pending.outboxId) throw new Error("No pending outbox");

    const result = ingestResendWebhookEvent(
      sqlite,
      {
        id: "evt_bounce",
        type: "email.bounced",
        occurredAt: "2026-01-15T12:03:00.000Z",
        emailId: "re_1",
      },
      "hash-3",
      NOTIFICATION_NOW,
    );
    expect(result.outcome).toBe("applied");
    expect(getNotificationSettings(sqlite, "w1").suppressed).toBe(true);
    expect(getOutbox(sqlite, pending.outboxId)!.status).toBe("canceled");
    expect(getOutbox(sqlite, first.outboxId)!.status).toBe("suppressed");
  });

  it("records unmatched events without changing notification state", () => {
    const seeded = seedNotificationWorkspace(sqlite);
    seedOpportunity(sqlite, { workspaceId: seeded.workspaceId, trackIds: seeded.trackIds });
    const queued = queueEligibleAlert(sqlite, { workspaceId: "w1", opportunityId: "opp-1", now: NOTIFICATION_NOW });
    if (!queued.outboxId) throw new Error("No alert outbox");
    const before = getOutbox(sqlite, queued.outboxId)!.status;
    const result = ingestResendWebhookEvent(
      sqlite,
      { id: "evt_unknown", type: "email.delivered", occurredAt: "2026-01-15T12:02:00.000Z", emailId: "re_missing" },
      "hash-4",
      NOTIFICATION_NOW,
    );
    expect(result.outcome).toBe("unmatched");
    expect(getOutbox(sqlite, queued.outboxId)!.status).toBe(before);
  });
});
