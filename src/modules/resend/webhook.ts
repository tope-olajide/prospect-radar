import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { decryptSensitive } from "@/modules/notifications/address";
import { cancelPendingAlerts, getOutbox, type OutboxStatus } from "@/modules/notifications/outbox";
import { getNotificationSettings, suppressNotificationAddress } from "@/modules/notifications/settings";

export interface ResendWebhookEvent {
  id: string;
  type: string;
  occurredAt: string | null;
  emailId: string;
}

const STATUS_RANK: Record<string, number> = {
  scheduled: 0,
  queued: 0,
  sending: 1,
  unknown: 1,
  accepted: 2,
  failed: 3,
  suppressed: 3,
  delivered: 4,
  canceled: 5,
};

function headerValue(headers: Headers, name: string): string | null {
  const value = headers.get(name);
  return value && value.trim() ? value.trim() : null;
}

export function verifyResendWebhookSignature(input: {
  rawBody: string;
  headers: Headers;
  secret: string | undefined;
  now?: Date;
  toleranceMs?: number;
}): { ok: true; eventId: string } | { ok: false; code: string } {
  const secret = input.secret?.trim();
  if (!secret) return { ok: false, code: "WEBHOOK_NOT_CONFIGURED" };
  const eventId = headerValue(input.headers, "svix-id");
  const timestamp = headerValue(input.headers, "svix-timestamp");
  const signatures = headerValue(input.headers, "svix-signature");
  if (!eventId || !timestamp || !signatures) return { ok: false, code: "MISSING_SIGNATURE" };
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds)) return { ok: false, code: "INVALID_SIGNATURE" };
  const tolerance = input.toleranceMs ?? 5 * 60 * 1000;
  const now = input.now ?? new Date();
  if (Math.abs(now.getTime() - seconds * 1000) > tolerance) return { ok: false, code: "STALE_SIGNATURE" };
  const keyValue = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  let key: Buffer;
  try {
    key = Buffer.from(keyValue, "base64");
  } catch {
    return { ok: false, code: "INVALID_SIGNATURE" };
  }
  if (key.length === 0) return { ok: false, code: "INVALID_SIGNATURE" };
  const expected = crypto
    .createHmac("sha256", key)
    .update(`${eventId}.${timestamp}.${input.rawBody}`)
    .digest();
  const provided = signatures
    .split(" ")
    .map((part) => part.split(",", 2))
    .filter(([version, signature]) => version === "v1" && typeof signature === "string")
    .map(([, signature]) => signature as string);
  if (provided.length === 0) return { ok: false, code: "INVALID_SIGNATURE" };
  for (const signature of provided) {
    const bytes = Buffer.from(signature, "base64");
    if (bytes.length === expected.length && crypto.timingSafeEqual(bytes, expected)) {
      return { ok: true, eventId };
    }
  }
  return { ok: false, code: "INVALID_SIGNATURE" };
}

function validOccurredAt(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

export function parseResendWebhookEvent(rawBody: string, signatureEventId: string): ResendWebhookEvent | null {
  try {
    const body = JSON.parse(rawBody) as {
      type?: unknown;
      created_at?: unknown;
      data?: { email_id?: unknown; created_at?: unknown };
    };
    if (typeof body.type !== "string" || typeof body.data?.email_id !== "string") return null;
    if (body.data.email_id.length === 0 || body.data.email_id.length > 200) return null;
    return {
      id: signatureEventId,
      type: body.type,
      occurredAt: validOccurredAt(body.created_at) ?? validOccurredAt(body.data.created_at),
      emailId: body.data.email_id,
    };
  } catch {
    return null;
  }
}

function requestedStatus(type: string): OutboxStatus | null {
  if (type === "email.sent") return "accepted";
  if (type === "email.delivered") return "delivered";
  if (type === "email.delivery_delayed") return "unknown";
  if (type === "email.failed") return "failed";
  if (type === "email.bounced" || type === "email.complained") return "suppressed";
  return null;
}

function payloadAddressHash(encrypted: string): string | null {
  try {
    const payload = JSON.parse(decryptSensitive(encrypted)) as { addressHash?: unknown };
    return typeof payload.addressHash === "string" ? payload.addressHash : null;
  } catch {
    return null;
  }
}

export interface IngestResult {
  outcome: "duplicate" | "unmatched" | "ignored_event" | "ignored_older" | "ignored_regression" | "applied";
  status?: string;
}

export function ingestResendWebhookEvent(
  sqlite: Database.Database,
  event: ResendWebhookEvent,
  payloadHash: string,
  now = new Date(),
): IngestResult {
  return sqlite.transaction((): IngestResult => {
    const existing = sqlite
      .prepare("SELECT provider_event_id FROM notification_webhook_events WHERE provider_event_id = ?")
      .get(event.id);
    if (existing) return { outcome: "duplicate" };
    const requested = requestedStatus(event.type);
    const insertEvent = (outcome: string) => {
      sqlite
        .prepare(
          `INSERT INTO notification_webhook_events
            (provider_event_id, provider_message_id, event_type, occurred_at, received_at, payload_hash, outcome)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(event.id, event.emailId, event.type, event.occurredAt, now.toISOString(), payloadHash, outcome);
    };
    if (!requested) {
      insertEvent("ignored_event");
      return { outcome: "ignored_event" };
    }
    const outboxRow = sqlite
      .prepare(
        `SELECT id FROM notification_outbox
         WHERE provider_message_id = ? AND purpose IN ('alert', 'digest', 'test') ORDER BY created_at DESC LIMIT 1`,
      )
      .get(event.emailId) as { id: string } | undefined;
    if (!outboxRow) {
      insertEvent("unmatched");
      return { outcome: "unmatched" };
    }
    const outbox = getOutbox(sqlite, outboxRow.id);
    if (!outbox) {
      insertEvent("unmatched");
      return { outcome: "unmatched" };
    }
    if (event.occurredAt && outbox.lastEventAt && Date.parse(event.occurredAt) < Date.parse(outbox.lastEventAt)) {
      insertEvent("ignored_older");
      return { outcome: "ignored_older", status: outbox.status };
    }
    const currentRank = STATUS_RANK[outbox.status] ?? 0;
    const requestedRank = STATUS_RANK[requested] ?? 0;
    const permanentProblem = event.type === "email.bounced" || event.type === "email.complained";
    if (!permanentProblem && requestedRank < currentRank) {
      insertEvent("ignored_regression");
      return { outcome: "ignored_regression", status: outbox.status };
    }

    const nextStatus = requested === "suppressed" && currentRank > STATUS_RANK.suppressed ? outbox.status : requested;
    sqlite
      .prepare(
        `UPDATE notification_outbox
         SET status = ?, last_event_at = COALESCE(?, last_event_at),
             delivered_at = CASE WHEN ? = 'delivered' THEN COALESCE(?, delivered_at) ELSE delivered_at END,
             last_error_code = CASE WHEN ? IN ('suppressed', 'failed') THEN ? ELSE last_error_code END,
             last_error = CASE WHEN ? IN ('suppressed', 'failed') THEN ? ELSE last_error END,
             updated_at = ?
         WHERE id = ?`,
      )
      .run(
        nextStatus,
        event.occurredAt,
        nextStatus,
        event.occurredAt ?? now.toISOString(),
        nextStatus,
        event.type === "email.bounced" ? "EMAIL_BOUNCED" : event.type === "email.complained" ? "EMAIL_COMPLAINED" : "EMAIL_FAILED",
        nextStatus,
        permanentProblem ? "The address was suppressed after a permanent delivery problem." : "The provider reported a delivery failure.",
        now.toISOString(),
        outbox.id,
      );

    if (permanentProblem) {
      const addressHash = payloadAddressHash(outbox.payloadEncrypted);
      if (addressHash) {
        const settings = getNotificationSettings(sqlite, outbox.workspaceId);
        if (settings.addressHash === addressHash) {
          suppressNotificationAddress(
            sqlite,
            outbox.workspaceId,
            addressHash,
            event.type === "email.bounced" ? "Permanent email bounce" : "Email complaint",
            now,
          );
        }
      }
      cancelPendingAlerts(
        sqlite,
        outbox.workspaceId,
        "EMAIL_SUPPRESSED",
        "Pending alerts were canceled after a permanent delivery problem.",
        now,
      );
    }
    insertEvent("applied");
    return { outcome: "applied", status: nextStatus };
  }).immediate();
}
