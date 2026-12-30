import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { encryptSensitive } from "@/modules/notifications/address";
import { evaluateNotificationEligibility } from "@/modules/notifications/eligibility";
import { nextDigestAt } from "@/modules/notifications/schedule";
import { getNotificationSettings } from "@/modules/notifications/settings";
import { issueOpaqueToken } from "@/modules/notifications/tokens";
import { enqueueJob } from "@/jobs/store";

export type OutboxPurpose = "verification" | "alert" | "digest" | "test";
export type OutboxStatus =
  | "scheduled"
  | "queued"
  | "sending"
  | "accepted"
  | "delivered"
  | "failed"
  | "suppressed"
  | "unknown"
  | "canceled";

export interface NotificationItemPayload {
  itemId?: string;
  title: string;
  trackIds: string[];
  trackTypes: string[];
  matchReasons: string[];
  source: {
    provider: string;
    url: string;
    availability: string;
    uncertainty: string;
  };
  score: number;
  opportunityId: string;
}

export type FrozenPayload =
  | {
      version: 1;
      kind: "verification";
      addressHash: string;
      token: string;
    }
  | {
      version: 1;
      kind: "alert";
      addressHash: string;
      item: NotificationItemPayload;
      unsubscribeToken: string;
    }
  | {
      version: 1;
      kind: "digest";
      addressHash: string;
      items: NotificationItemPayload[];
      unsubscribeToken: string;
    }
  | {
      version: 1;
      kind: "test";
      addressHash: string;
    };

export interface OutboxRecord {
  id: string;
  workspaceId: string;
  purpose: OutboxPurpose;
  recipientRef: string;
  payloadEncrypted: string;
  payloadHash: string;
  idempotencyKey: string;
  status: OutboxStatus;
  attemptCount: number;
  nextAttemptAt: string | null;
  windowExpiresAt: string | null;
  lastErrorCode: string | null;
  lastError: string | null;
  providerMessageId: string | null;
  acceptedAt: string | null;
  deliveredAt: string | null;
  lastEventAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface OutboxRow {
  id: string;
  workspace_id: string;
  purpose: OutboxPurpose;
  recipient_ref: string;
  payload_encrypted: string;
  payload_hash: string;
  idempotency_key: string;
  status: OutboxStatus;
  attempt_count: number;
  next_attempt_at: string | null;
  window_expires_at: string | null;
  last_error_code: string | null;
  last_error: string | null;
  provider_message_id: string | null;
  accepted_at: string | null;
  delivered_at: string | null;
  last_event_at: string | null;
  created_at: string;
  updated_at: string;
}

function toOutbox(row: OutboxRow): OutboxRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    purpose: row.purpose,
    recipientRef: row.recipient_ref,
    payloadEncrypted: row.payload_encrypted,
    payloadHash: row.payload_hash,
    idempotencyKey: row.idempotency_key,
    status: row.status,
    attemptCount: row.attempt_count,
    nextAttemptAt: row.next_attempt_at,
    windowExpiresAt: row.window_expires_at,
    lastErrorCode: row.last_error_code,
    lastError: row.last_error,
    providerMessageId: row.provider_message_id,
    acceptedAt: row.accepted_at,
    deliveredAt: row.delivered_at,
    lastEventAt: row.last_event_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getOutbox(sqlite: Database.Database, id: string): OutboxRecord | null {
  const row = sqlite.prepare("SELECT * FROM notification_outbox WHERE id = ?").get(id) as OutboxRow | undefined;
  return row ? toOutbox(row) : null;
}

function insertOutbox(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    purpose: OutboxPurpose;
    recipientRef: string;
    idempotencyKey: string;
    payload?: FrozenPayload;
    status: "scheduled" | "queued";
    nextAttemptAt?: string | null;
    now: Date;
  },
): string {
  const id = crypto.randomUUID();
  const payloadEncrypted = input.payload ? encryptSensitive(JSON.stringify(input.payload)) : "";
  const payloadHash = input.payload
    ? crypto.createHash("sha256").update(JSON.stringify(input.payload)).digest("hex")
    : "";
  sqlite
    .prepare(
      `INSERT INTO notification_outbox
        (id, workspace_id, purpose, recipient_ref, payload_encrypted, payload_hash, idempotency_key,
         status, attempt_count, next_attempt_at, window_expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.workspaceId,
      input.purpose,
      input.recipientRef,
      payloadEncrypted,
      payloadHash,
      input.idempotencyKey,
      input.status,
      input.nextAttemptAt ?? null,
      input.payload && input.status === "queued"
        ? new Date(input.now.getTime() + 24 * 60 * 60 * 1000).toISOString()
        : null,
      input.now.toISOString(),
      input.now.toISOString(),
    );
  return id;
}

function enqueueDispatchJob(
  sqlite: Database.Database,
  input: { workspaceId: string; outboxId: string; availableAt?: string; dedupeKey?: string },
): void {
  enqueueJob(sqlite, {
    workspaceId: input.workspaceId,
    kind: "notification.dispatch",
    payload: { outboxId: input.outboxId },
    dedupeKey: input.dedupeKey ?? `notification.dispatch:${input.outboxId}`,
    availableAt: input.availableAt,
  });
}

export function queueVerificationEmail(
  sqlite: Database.Database,
  input: { workspaceId: string; addressHash: string; token: string; now?: Date },
): string {
  const now = input.now ?? new Date();
  return sqlite.transaction(() => {
    const outboxId = insertOutbox(sqlite, {
      workspaceId: input.workspaceId,
      purpose: "verification",
      recipientRef: input.workspaceId,
      idempotencyKey: `verification:${input.addressHash}:${crypto.randomUUID()}`,
      payload: { version: 1, kind: "verification", addressHash: input.addressHash, token: input.token },
      status: "queued",
      now,
    });
    enqueueDispatchJob(sqlite, { workspaceId: input.workspaceId, outboxId });
    return outboxId;
  }).immediate();
}

function itemFromPayload(
  sqlite: Database.Database,
  item: {
    id: string;
    opportunity_id: string;
    title: string;
    track_ids_json: string;
    match_reasons_json: string;
    source_json: string;
    score: number;
  },
): NotificationItemPayload {
  const parse = (value: string): unknown[] => {
    try {
      return JSON.parse(value) as unknown[];
    } catch {
      return [];
    }
  };
  const parseObject = (value: string): Record<string, unknown> => {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };
  const source = parseObject(item.source_json);
  const trackIds = parse(item.track_ids_json).filter((value): value is string => typeof value === "string");
  const trackTypes =
    trackIds.length === 0
      ? []
      : (
          sqlite
            .prepare(`SELECT type FROM tracks WHERE id IN (${trackIds.map(() => "?").join(",")})`)
            .all(...trackIds) as { type: string }[]
        ).map((row) => row.type);
  return {
    itemId: item.id,
    title: item.title,
    trackIds,
    trackTypes: [...new Set(trackTypes)],
    matchReasons: parse(item.match_reasons_json).filter((value): value is string => typeof value === "string"),
    source: {
      provider: String(source.provider ?? "unknown"),
      url: String(source.url ?? ""),
      availability: String(source.availability ?? "unknown"),
      uncertainty: String(source.uncertainty ?? "Some opportunity details remain unverified."),
    },
    score: Number(item.score) || 0,
    opportunityId: item.opportunity_id,
  };
}

export function freezeDigestOutbox(
  sqlite: Database.Database,
  outboxId: string,
  now = new Date(),
): boolean {
  return sqlite.transaction(() => {
    const outbox = getOutbox(sqlite, outboxId);
    if (!outbox || outbox.purpose !== "digest" || outbox.payloadEncrypted) return false;
    const settings = getNotificationSettings(sqlite, outbox.workspaceId);
    if (!settings.addressHash) return false;
    const items = sqlite
      .prepare(
        `SELECT i.* FROM notification_items i
         JOIN notification_outbox_items oi ON oi.item_id = i.id
         WHERE oi.outbox_id = ? AND i.status = 'queued_digest'`,
      )
      .all(outboxId) as {
      id: string;
      opportunity_id: string;
      title: string;
      track_ids_json: string;
      match_reasons_json: string;
      source_json: string;
      score: number;
    }[];
    if (items.length === 0) {
      sqlite
        .prepare(
          `UPDATE notification_outbox SET status = 'canceled', last_error_code = 'EMPTY_DIGEST',
             last_error = 'The digest had no eligible opportunities.', updated_at = ? WHERE id = ?`,
        )
        .run(now.toISOString(), outboxId);
      return false;
    }
    const token = issueOpaqueToken(sqlite, {
      workspaceId: outbox.workspaceId,
      addressHash: settings.addressHash,
      purpose: "unsubscribe",
      now,
    }).token;
    const payload: FrozenPayload = {
      version: 1,
      kind: "digest",
      addressHash: settings.addressHash,
      items: items.map((item) => itemFromPayload(sqlite, item)),
      unsubscribeToken: token,
    };
    sqlite
      .prepare(
        `UPDATE notification_outbox
         SET payload_encrypted = ?, payload_hash = ?, window_expires_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        encryptSensitive(JSON.stringify(payload)),
        crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex"),
        new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(),
        now.toISOString(),
        outboxId,
      );
    return true;
  }).immediate();
}

export function queueEligibleAlert(
  sqlite: Database.Database,
  input: { workspaceId: string; opportunityId: string; now?: Date },
): { queued: boolean; reason: string; itemId?: string; outboxId?: string } {
  const now = input.now ?? new Date();
  return sqlite.transaction(() => {
    const eligibility = evaluateNotificationEligibility(sqlite, {
      workspaceId: input.workspaceId,
      opportunityId: input.opportunityId,
      now,
    });
    if (!eligibility.eligible || !eligibility.candidate) {
      return { queued: false, reason: eligibility.reason ?? "ineligible" };
    }
    const { candidate } = eligibility;
    const itemId = crypto.randomUUID();
    const inserted = sqlite
      .prepare(
        `INSERT OR IGNORE INTO notification_items
          (id, workspace_id, opportunity_id, generation_key, track_ids_json, title,
           match_reasons_json, source_json, score, status, created_at, updated_at)
         VALUES (?, ?, ?, 'opportunity', ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        itemId,
        candidate.item.workspaceId,
        candidate.item.opportunityId,
        JSON.stringify(candidate.item.trackIds),
        candidate.item.title,
        JSON.stringify(candidate.item.matchReasons),
        JSON.stringify(candidate.item.source),
        candidate.item.score,
        candidate.settings.cadence === "immediate" ? "queued" : "queued_digest",
        now.toISOString(),
        now.toISOString(),
      );
    if (inserted.changes === 0) {
      const existing = sqlite
        .prepare("SELECT id, track_ids_json FROM notification_items WHERE workspace_id = ? AND opportunity_id = ? AND generation_key = 'opportunity'")
        .get(input.workspaceId, input.opportunityId) as { id: string; track_ids_json: string };
      let existingTracks: string[] = [];
      try {
        existingTracks = JSON.parse(existing.track_ids_json) as string[];
      } catch {
        existingTracks = [];
      }
      const combined = [...new Set([...existingTracks, ...candidate.item.trackIds])];
      sqlite
        .prepare("UPDATE notification_items SET track_ids_json = ?, updated_at = ? WHERE id = ?")
        .run(JSON.stringify(combined), now.toISOString(), existing.id);
      return { queued: false, reason: "duplicate", itemId: existing.id };
    }

    if (candidate.settings.cadence === "immediate") {
      const payload: FrozenPayload = {
        version: 1,
        kind: "alert",
        addressHash: candidate.settings.addressHash ?? "",
        item: { ...candidate.item, itemId },
        unsubscribeToken: issueOpaqueToken(sqlite, {
          workspaceId: input.workspaceId,
          addressHash: candidate.settings.addressHash ?? "",
          purpose: "unsubscribe",
          now,
        }).token,
      };
      const outboxId = insertOutbox(sqlite, {
        workspaceId: input.workspaceId,
        purpose: "alert",
        recipientRef: input.workspaceId,
        idempotencyKey: `alert:${itemId}`,
        payload,
        status: "queued",
        now,
      });
      sqlite.prepare("INSERT INTO notification_outbox_items (outbox_id, item_id) VALUES (?, ?)").run(outboxId, itemId);
      enqueueDispatchJob(sqlite, { workspaceId: input.workspaceId, outboxId });
      return { queued: true, reason: "queued", itemId, outboxId };
    }

    const storedNext = candidate.settings.nextDigestAt ? new Date(candidate.settings.nextDigestAt) : null;
    const due =
      storedNext && storedNext.getTime() > now.getTime()
        ? storedNext
        : nextDigestAt(now, candidate.settings.cadence, candidate.settings.timezone);
    const dueIso = due.toISOString();
    const idempotencyKey = `digest:${input.workspaceId}:${dueIso}`;
    const existing = sqlite
      .prepare("SELECT id FROM notification_outbox WHERE idempotency_key = ?")
      .get(idempotencyKey) as { id: string } | undefined;
    let outboxId = existing?.id;
    if (!outboxId) {
      outboxId = insertOutbox(sqlite, {
        workspaceId: input.workspaceId,
        purpose: "digest",
        recipientRef: input.workspaceId,
        idempotencyKey,
        status: "scheduled",
        nextAttemptAt: dueIso,
        now,
      });
      enqueueDispatchJob(sqlite, {
        workspaceId: input.workspaceId,
        outboxId,
        availableAt: dueIso,
      });
    }
    sqlite.prepare("INSERT INTO notification_outbox_items (outbox_id, item_id) VALUES (?, ?)").run(outboxId, itemId);
    sqlite
      .prepare("UPDATE notification_settings SET next_digest_at = ?, updated_at = ? WHERE workspace_id = ?")
      .run(dueIso, now.toISOString(), input.workspaceId);
    return { queued: false, reason: "scheduled_digest", itemId, outboxId };
  }).immediate();
}

export function queueTestEmail(
  sqlite: Database.Database,
  input: { workspaceId: string; addressHash: string; now?: Date },
): string {
  const now = input.now ?? new Date();
  return sqlite.transaction(() => {
    const outboxId = insertOutbox(sqlite, {
      workspaceId: input.workspaceId,
      purpose: "test",
      recipientRef: input.workspaceId,
      idempotencyKey: `test:${input.workspaceId}:${now.toISOString()}:${crypto.randomUUID()}`,
      payload: { version: 1, kind: "test", addressHash: input.addressHash },
      status: "queued",
      now,
    });
    enqueueDispatchJob(sqlite, { workspaceId: input.workspaceId, outboxId });
    return outboxId;
  }).immediate();
}

export function cancelPendingAlerts(
  sqlite: Database.Database,
  workspaceId: string,
  code: string,
  message: string,
  now = new Date(),
): number {
  return sqlite.transaction(() => {
    const result = sqlite
      .prepare(
        `UPDATE notification_outbox
         SET status = 'canceled', last_error_code = ?, last_error = ?, updated_at = ?
         WHERE workspace_id = ? AND status IN ('scheduled', 'queued')
           AND purpose IN ('alert', 'digest')`,
      )
      .run(code, message.slice(0, 300), now.toISOString(), workspaceId);
    sqlite
      .prepare(
        `UPDATE notification_items SET status = 'canceled', updated_at = ?
         WHERE workspace_id = ? AND status IN ('queued', 'queued_digest')`,
      )
      .run(now.toISOString(), workspaceId);
    return result.changes;
  }).immediate();
}

export function enqueueOutbox(
  sqlite: Database.Database,
  workspaceId: string,
  type: OutboxPurpose,
  payload: unknown,
): string {
  const now = new Date();
  const id = crypto.randomUUID();
  sqlite
    .prepare(
      `INSERT INTO notification_outbox
        (id, workspace_id, purpose, recipient_ref, payload_encrypted, payload_hash, idempotency_key,
         status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?)`,
    )
    .run(
      id,
      workspaceId,
      type,
      workspaceId,
      encryptSensitive(JSON.stringify(payload)),
      crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex"),
      `${type}:${id}`,
      now.toISOString(),
      now.toISOString(),
    );
  return id;
}

export function listOutbox(sqlite: Database.Database, status?: OutboxStatus): OutboxRecord[] {
  const rows = status
    ? (sqlite.prepare("SELECT * FROM notification_outbox WHERE status = ? ORDER BY created_at ASC").all(status) as OutboxRow[])
    : (sqlite.prepare("SELECT * FROM notification_outbox ORDER BY created_at ASC").all() as OutboxRow[]);
  return rows.map(toOutbox);
}

const STATUS_DETAIL: Record<OutboxStatus, string> = {
  scheduled: "Waiting for the next digest window.",
  queued: "Queued for the worker.",
  sending: "A send is in progress.",
  accepted: "Accepted by the provider; delivery is not confirmed yet.",
  delivered: "A verified provider event confirms delivery.",
  failed: "The message could not be sent.",
  suppressed: "Suppressed after a delivery problem.",
  unknown: "The provider outcome is uncertain; reconcile before retrying.",
  canceled: "Canceled before dispatch.",
};

export function listNotificationDeliveries(
  sqlite: Database.Database,
  workspaceId: string,
  limit = 20,
): Array<{
  id: string;
  purpose: OutboxPurpose;
  status: OutboxStatus;
  statusDetail: string;
  createdAt: string;
  acceptedAt: string | null;
  deliveredAt: string | null;
  items: Array<{ title: string; matchReasons: string[] }>;
}> {
  const rows = sqlite
    .prepare(
      `SELECT * FROM notification_outbox WHERE workspace_id = ? AND purpose IN ('alert', 'digest', 'test')
       ORDER BY created_at DESC LIMIT ?`,
    )
    .all(workspaceId, Math.max(1, Math.min(limit, 100))) as OutboxRow[];
  return rows.map((row) => {
    const items = sqlite
      .prepare(
        `SELECT i.title, i.match_reasons_json FROM notification_items i
         JOIN notification_outbox_items oi ON oi.item_id = i.id WHERE oi.outbox_id = ?`,
      )
      .all(row.id) as { title: string; match_reasons_json: string }[];
    return {
      id: row.id,
      purpose: row.purpose,
      status: row.status,
      statusDetail: STATUS_DETAIL[row.status],
      createdAt: row.created_at,
      acceptedAt: row.accepted_at,
      deliveredAt: row.delivered_at,
      items: items.map((item) => {
        let reasons: string[] = [];
        try {
          reasons = JSON.parse(item.match_reasons_json) as string[];
        } catch {
          reasons = [];
        }
        return { title: item.title, matchReasons: reasons };
      }),
    };
  });
}
