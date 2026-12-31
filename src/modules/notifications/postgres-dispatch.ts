import crypto from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Pool, PoolClient } from "pg";
import {
  withPostgresTransaction,
  type PostgresTenantContext,
} from "@/db/postgres/pool";
import {
  addressLookupHash,
  decryptSensitive,
  encryptSensitive,
  normalizeEmailAddress,
} from "@/modules/notifications/address";
import type {
  FrozenPayload,
  NotificationItemPayload,
  OutboxPurpose,
  OutboxStatus,
} from "@/modules/notifications/outbox";
import { renderNotificationEmail } from "@/modules/resend/dispatch";
import { notificationAppOrigin } from "@/modules/resend/config";
import {
  evaluateStagingNotificationEligibility,
  getStagingOutboxRow,
  issueStagingToken,
  lockStagingNotificationSettings,
  type StagingOutboxDetail,
} from "./postgres";
import type { NotificationSettings } from "@/modules/notifications/settings";

const MAX_OUTBOX_ATTEMPTS = 5;
const IDEMPOTENCY_WINDOW_MS = 24 * 60 * 60 * 1000;
const SENDING_STALE_MS = 60 * 1000;
const MAX_RETRY_DELAY_MS = 2 * 60 * 60 * 1000;

export type StagingDispatchStatus =
  | "accepted"
  | "failed"
  | "canceled"
  | "suppressed"
  | "unknown"
  | "not_due"
  | "missing";

export interface StagingDispatchResult {
  status: StagingDispatchStatus;
  retry?: boolean;
  delayMs?: number;
  providerMessageId?: string;
  attempt?: number;
  deliveryMode?: "mocked";
}

export type StagingDeliveryFailureKind = "transient" | "unknown" | "permanent";

export class StagingNotificationDeliveryError extends Error {
  constructor(
    public readonly code: string,
    public readonly kind: StagingDeliveryFailureKind,
    message: string,
  ) {
    super(message);
    this.name = "StagingNotificationDeliveryError";
  }
}

export interface StagingNotificationAdapter {
  readonly name: string;
  readonly mode: "mocked";
  send(message: {
    to: string;
    subject: string;
    text: string;
    html: string;
    idempotencyKey: string;
    outboxId: string;
    kind: FrozenPayload["kind"];
  }): Promise<{ id: string }>;
}

export interface StagingTestSinkOptions {
  /**
   * Optional private local directory for the labelled mocked test sink. Files
   * are never logged or served by the application; an operator or browser
   * test reads them to retrieve verification and opt-out links.
   */
  directory: string;
}

/**
 * Deterministic local double used by default for staging notification
 * delivery. Nothing is sent to a provider and every outbox row is recorded
 * with delivery_mode = 'mocked'.
 */
export function createMockedStagingNotificationAdapter(
  sink: StagingTestSinkOptions | null = null,
): StagingNotificationAdapter {
  return {
    name: "mocked",
    mode: "mocked",
    async send(message) {
      const id = `mocked-${crypto.randomUUID()}`;
      if (sink) {
        await mkdir(sink.directory, { recursive: true, mode: 0o700 });
        const file = path.join(
          sink.directory,
          `${Date.now()}-${crypto.randomUUID()}.json`,
        );
        await writeFile(
          file,
          `${JSON.stringify(
            {
              purpose: "notification",
              deliveryMode: "mocked",
              kind: message.kind,
              outboxId: message.outboxId,
              idempotencyKey: message.idempotencyKey,
              to: message.to,
              subject: message.subject,
              text: message.text,
              html: message.html,
              providerMessageId: id,
              createdAt: new Date().toISOString(),
            },
            null,
            2,
          )}\n`,
          { encoding: "utf8", mode: 0o600 },
        );
      }
      return { id };
    },
  };
}

export interface StagingDispatchDependencies {
  now?: () => Date;
  origin?: string;
  adapter?: StagingNotificationAdapter;
  testSink?: StagingTestSinkOptions | null;
}

type OutboxRowDetail = StagingOutboxDetail & {
  recipientRef: string;
  payloadEncrypted: string;
  payloadHash: string;
  idempotencyKey: string;
};

type PreparedDispatch =
  | { kind: "result"; result: StagingDispatchResult }
  | {
      kind: "send";
      outboxId: string;
      workspaceId: string;
      attempt: number;
      to: string;
      payload: FrozenPayload;
      idempotencyKey: string;
      windowExpiresAt: string;
      consentSnapshot: string;
      suppressionSnapshot: string;
    };

function decryptPayload(encrypted: string): FrozenPayload | null {
  if (!encrypted) return null;
  try {
    const parsed = JSON.parse(decryptSensitive(encrypted)) as FrozenPayload;
    return parsed && parsed.version === 1 ? parsed : null;
  } catch {
    return null;
  }
}

function payloadHashOf(payload: FrozenPayload): string {
  return crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

function cancellationReason(
  settings: NotificationSettings | null,
  payload: FrozenPayload,
): string | null {
  if (!settings || !settings.addressHash) return "SETTINGS_UNAVAILABLE";
  if (settings.addressHash !== payload.addressHash) return "ADDRESS_CHANGED";
  if (payload.kind === "verification") {
    return settings.addressStatus === "pending"
      ? null
      : "VERIFICATION_NO_LONGER_PENDING";
  }
  if (payload.kind === "test") {
    if (settings.addressStatus !== "verified") return "EMAIL_NOT_VERIFIED";
    if (settings.suppressed) return "EMAIL_SUPPRESSED";
    return null;
  }
  if (settings.addressStatus !== "verified") return "EMAIL_NOT_VERIFIED";
  if (!settings.consent) return "CONSENT_REVOKED";
  if (settings.suppressed) return "EMAIL_SUPPRESSED";
  return null;
}

function snapshotsFor(
  settings: NotificationSettings | null,
  payload: FrozenPayload,
): { consentSnapshot: string; suppressionSnapshot: string } {
  const needsConsent = payload.kind === "alert" || payload.kind === "digest";
  return {
    consentSnapshot: !needsConsent
      ? "not_required"
      : settings?.consent
        ? "granted"
        : "revoked",
    suppressionSnapshot: settings?.suppressed ? "suppressed" : "clear",
  };
}

async function markOutbox(
  client: PoolClient,
  workspaceId: string,
  outboxId: string,
  input: {
    status: OutboxStatus;
    code?: string | null;
    message?: string | null;
    nextAttemptAt?: string | null;
    providerMessageId?: string | null;
    acceptedAt?: string | null;
    now: Date;
  },
): Promise<void> {
  await client.query(
    `UPDATE notification_outbox
        SET status = $3,
            last_error_code = $4,
            last_error = $5,
            next_attempt_at = $6,
            provider_message_id = COALESCE($7, provider_message_id),
            accepted_at = COALESCE($8, accepted_at),
            updated_at = $9
      WHERE workspace_id = $1 AND id = $2`,
    [
      workspaceId,
      outboxId,
      input.status,
      input.code ?? null,
      input.message ? input.message.slice(0, 300) : null,
      input.nextAttemptAt ?? null,
      input.providerMessageId ?? null,
      input.acceptedAt ?? null,
      input.now.toISOString(),
    ],
  );
}

async function markItems(
  client: PoolClient,
  workspaceId: string,
  outboxId: string,
  status: string,
  now: Date,
): Promise<void> {
  await client.query(
    `UPDATE notification_items i
        SET status = $3, updated_at = $4
       FROM notification_outbox_items oi
      WHERE oi.workspace_id = $1 AND oi.outbox_id = $2
        AND oi.workspace_id = i.workspace_id AND oi.item_id = i.id`,
    [workspaceId, outboxId, status, now.toISOString()],
  );
}

async function freezeDigestPayload(
  client: PoolClient,
  workspaceId: string,
  outbox: OutboxRowDetail,
  settings: NotificationSettings | null,
  now: Date,
): Promise<{ payloadEncrypted: string; payloadHash: string } | null> {
  if (!settings || !settings.addressHash) {
    await markOutbox(client, workspaceId, outbox.id, {
      status: "canceled",
      code: "SETTINGS_UNAVAILABLE",
      message: "Notification settings are unavailable for this digest.",
      now,
    });
    await markItems(client, workspaceId, outbox.id, "canceled", now);
    return null;
  }
  const result = await client.query<{
    id: string;
    opportunity_id: string;
    title: string;
    track_ids_json: unknown;
    match_reasons_json: unknown;
    source_json: unknown;
    score: number | string | null;
  }>(
    `SELECT i.id, i.opportunity_id, i.title, i.track_ids_json,
            i.match_reasons_json, i.source_json, i.score
       FROM notification_items i
       JOIN notification_outbox_items oi
         ON oi.workspace_id = i.workspace_id AND oi.item_id = i.id
      WHERE oi.workspace_id = $1 AND oi.outbox_id = $2
        AND i.status = 'queued_digest'
      ORDER BY i.created_at ASC, i.id ASC`,
    [workspaceId, outbox.id],
  );
  if (result.rows.length === 0) {
    await markOutbox(client, workspaceId, outbox.id, {
      status: "canceled",
      code: "EMPTY_DIGEST",
      message: "The digest had no eligible opportunities.",
      now,
    });
    return null;
  }
  const asStringArray = (value: unknown): string[] => {
    if (Array.isArray(value)) {
      return value.filter((entry): entry is string => typeof entry === "string");
    }
    return [];
  };
  const asRecord = (value: unknown): Record<string, unknown> => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
    return {};
  };
  const allTrackIds = [
    ...new Set(result.rows.flatMap((row) => asStringArray(row.track_ids_json))),
  ];
  const trackTypes = new Map<string, string>();
  if (allTrackIds.length > 0) {
    const types = await client.query<{ id: string; type: string }>(
      `SELECT t.id, t.type
         FROM tracks t JOIN profiles p ON p.id = t.profile_id
        WHERE p.workspace_id = $1 AND t.id = ANY($2::uuid[])`,
      [workspaceId, allTrackIds],
    );
    for (const row of types.rows) trackTypes.set(row.id, row.type);
  }
  const items: NotificationItemPayload[] = result.rows.map((row) => {
    const trackIds = asStringArray(row.track_ids_json);
    const source = asRecord(row.source_json);
    return {
      itemId: row.id,
      opportunityId: row.opportunity_id,
      title: row.title,
      trackIds,
      trackTypes: [
        ...new Set(
          trackIds
            .map((trackId) => trackTypes.get(trackId))
            .filter((value): value is string => Boolean(value)),
        ),
      ],
      matchReasons: asStringArray(row.match_reasons_json),
      source: {
        provider: String(source.provider ?? "unknown"),
        url: String(source.url ?? ""),
        availability: String(source.availability ?? "unknown"),
        uncertainty: String(
          source.uncertainty ?? "Some opportunity details remain unverified.",
        ),
      },
      score: Number(row.score ?? 0) || 0,
    };
  });
  const unsubscribe = await issueStagingToken(client, {
    workspaceId,
    addressHash: settings.addressHash,
    purpose: "unsubscribe",
    now,
  });
  const payload: FrozenPayload = {
    version: 1,
    kind: "digest",
    addressHash: settings.addressHash,
    items,
    unsubscribeToken: unsubscribe.token,
  };
  const encrypted = encryptSensitive(JSON.stringify(payload));
  const hash = payloadHashOf(payload);
  const windowExpiresAt = new Date(
    now.getTime() + IDEMPOTENCY_WINDOW_MS,
  ).toISOString();
  await client.query(
    `UPDATE notification_outbox
        SET payload_encrypted = $3, payload_hash = $4,
            window_expires_at = COALESCE(window_expires_at, $5),
            next_attempt_at = NULL, status = 'queued', updated_at = $6
      WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, outbox.id, encrypted, hash, windowExpiresAt, now.toISOString()],
  );
  return { payloadEncrypted: encrypted, payloadHash: hash };
}

async function prepareDispatch(
  pool: Pool,
  tenant: PostgresTenantContext,
  outboxId: string,
  now: Date,
): Promise<PreparedDispatch> {
  const { workspaceId } = tenant;
  return withPostgresTransaction(pool, tenant, async (client) => {
    // Lock order is settings then outbox, matching preference updates.
    const settings = await lockStagingNotificationSettings(client, workspaceId);
    const outbox = await getStagingOutboxRow(client, workspaceId, outboxId);
    if (!outbox) {
      return { kind: "result", result: { status: "missing" } };
    }
    if (outbox.status === "accepted" || outbox.status === "delivered") {
      return {
        kind: "result",
        result: {
          status: "accepted",
          providerMessageId: outbox.providerMessageId ?? undefined,
          deliveryMode: "mocked",
        },
      };
    }
    if (
      outbox.status === "failed" ||
      outbox.status === "suppressed" ||
      outbox.status === "canceled"
    ) {
      return {
        kind: "result",
        result: {
          status:
            outbox.status === "failed"
              ? "failed"
              : outbox.status === "suppressed"
                ? "suppressed"
                : "canceled",
        },
      };
    }
    if (outbox.status === "sending") {
      const updatedAt = outbox.updatedAt ? new Date(outbox.updatedAt).getTime() : 0;
      if (now.getTime() - updatedAt < SENDING_STALE_MS) {
        return {
          kind: "result",
          result: { status: "not_due", retry: true, delayMs: 5000 },
        };
      }
      // A stale sending row is a crashed prior attempt. Fall through to the
      // bounded retry checks below using the same idempotency key.
    }
    if (
      (outbox.status === "scheduled" || outbox.status === "queued") &&
      outbox.nextAttemptAt
    ) {
      const nextAt = new Date(outbox.nextAttemptAt).getTime();
      if (nextAt > now.getTime()) {
        return {
          kind: "result",
          result: {
            status: "not_due",
            retry: true,
            delayMs: Math.min(3_600_000, Math.max(1000, nextAt - now.getTime())),
          },
        };
      }
    }

    let current: OutboxRowDetail = outbox;
    if (
      current.status === "scheduled" &&
      current.purpose === "digest" &&
      !current.payloadEncrypted
    ) {
      const frozen = await freezeDigestPayload(
        client,
        workspaceId,
        current,
        settings,
        now,
      );
      if (!frozen) return { kind: "result", result: { status: "canceled" } };
      current = {
        ...current,
        payloadEncrypted: frozen.payloadEncrypted,
        payloadHash: frozen.payloadHash,
        status: "queued",
        nextAttemptAt: null,
      };
    }

    let payload = decryptPayload(current.payloadEncrypted);
    if (!payload) {
      await markOutbox(client, workspaceId, outboxId, {
        status: "failed",
        code: "INVALID_OUTBOX_PAYLOAD",
        message: "The queued email could not be read.",
        now,
      });
      return { kind: "result", result: { status: "failed" } };
    }

    const { consentSnapshot, suppressionSnapshot } = snapshotsFor(settings, payload);
    const cancellation = cancellationReason(settings, payload);
    if (cancellation) {
      const terminal: OutboxStatus =
        current.attemptCount > 0
          ? "unknown"
          : cancellation === "EMAIL_SUPPRESSED"
            ? "suppressed"
            : "canceled";
      await markOutbox(client, workspaceId, outboxId, {
        status: terminal,
        code: cancellation,
        message:
          "The message was not sent because current notification settings no longer allow it.",
        now,
      });
      if (terminal !== "unknown") {
        await markItems(client, workspaceId, outboxId, "canceled", now);
      }
      await client.query(
        `UPDATE notification_outbox
            SET consent_snapshot = $3, suppression_snapshot = $4
          WHERE workspace_id = $1 AND id = $2`,
        [workspaceId, outboxId, consentSnapshot, suppressionSnapshot],
      );
      return {
        kind: "result",
        result: {
          status:
            terminal === "unknown"
              ? "unknown"
              : terminal === "suppressed"
                ? "suppressed"
                : "canceled",
        },
      };
    }

    const to = normalizeEmailAddress(settings?.email ?? null);
    if (!to) {
      await markOutbox(client, workspaceId, outboxId, {
        status: "failed",
        code: "RECIPIENT_UNAVAILABLE",
        message: "The verified owner address is unavailable.",
        now,
      });
      return { kind: "result", result: { status: "failed" } };
    }
    if (addressLookupHash(to) !== payload.addressHash) {
      await markOutbox(client, workspaceId, outboxId, {
        status: current.attemptCount > 0 ? "unknown" : "canceled",
        code: "ADDRESS_CHANGED",
        message: "The recipient address changed before dispatch.",
        now,
      });
      if (current.attemptCount === 0) {
        await markItems(client, workspaceId, outboxId, "canceled", now);
      }
      return {
        kind: "result",
        result: {
          status: current.attemptCount > 0 ? "unknown" : "canceled",
        },
      };
    }

    if (payload.kind === "alert" || payload.kind === "digest") {
      const items = payload.kind === "alert" ? [payload.item] : payload.items;
      const stillEligible: NotificationItemPayload[] = [];
      const removedIds: string[] = [];
      for (const item of items) {
        const eligibility = await evaluateStagingNotificationEligibility(
          client,
          workspaceId,
          item.opportunityId,
        );
        if (eligibility.eligible) {
          stillEligible.push(item);
        } else if (item.itemId) {
          removedIds.push(item.itemId);
        }
      }
      const removed = items.length - stillEligible.length;
      if (removed > 0) {
        if (current.attemptCount > 0) {
          await markOutbox(client, workspaceId, outboxId, {
            status: "unknown",
            code: "OPPORTUNITY_NO_LONGER_ELIGIBLE",
            message:
              "The opportunity rules changed after an uncertain delivery attempt. Reconcile before sending again.",
            now,
          });
          return { kind: "result", result: { status: "unknown" } };
        }
        if (removedIds.length > 0) {
          await client.query(
            `UPDATE notification_items
                SET status = 'canceled', updated_at = $3
              WHERE workspace_id = $1 AND id = ANY($2::uuid[])
                AND status IN ('queued', 'queued_digest')`,
            [workspaceId, removedIds, now.toISOString()],
          );
        }
        if (payload.kind === "alert" || stillEligible.length === 0) {
          await markOutbox(client, workspaceId, outboxId, {
            status: "canceled",
            code: "OPPORTUNITY_NO_LONGER_ELIGIBLE",
            message: "The opportunity is no longer eligible under the saved alert rules.",
            now,
          });
          await markItems(client, workspaceId, outboxId, "canceled", now);
          return { kind: "result", result: { status: "canceled" } };
        }
        payload = { ...payload, items: stillEligible };
        const encrypted = encryptSensitive(JSON.stringify(payload));
        const hash = payloadHashOf(payload);
        await client.query(
          `UPDATE notification_outbox
              SET payload_encrypted = $3, payload_hash = $4, updated_at = $5
            WHERE workspace_id = $1 AND id = $2`,
          [workspaceId, outboxId, encrypted, hash, now.toISOString()],
        );
        current = { ...current, payloadEncrypted: encrypted, payloadHash: hash };
      }
    }

    if (current.attemptCount > 0) {
      const windowExpired =
        !current.windowExpiresAt ||
        new Date(current.windowExpiresAt).getTime() <= now.getTime();
      if (windowExpired) {
        await markOutbox(client, workspaceId, outboxId, {
          status: "unknown",
          code: "IDEMPOTENCY_WINDOW_EXPIRED",
          message:
            "The delivery outcome is uncertain and the idempotency window has closed. Reconcile before sending again.",
          now,
        });
        return { kind: "result", result: { status: "unknown" } };
      }
      if (current.attemptCount >= MAX_OUTBOX_ATTEMPTS) {
        await markOutbox(client, workspaceId, outboxId, {
          status: "unknown",
          code: "RETRY_LIMIT",
          message: "Automatic retries are paused for reconciliation.",
          now,
        });
        return { kind: "result", result: { status: "unknown" } };
      }
    }

    const attempt = current.attemptCount + 1;
    const windowExpiresAt =
      current.windowExpiresAt ??
      new Date(now.getTime() + IDEMPOTENCY_WINDOW_MS).toISOString();
    await client.query(
      `UPDATE notification_outbox
          SET status = 'sending', attempt_count = $3, window_expires_at = $4,
              delivery_mode = 'mocked', consent_snapshot = $5,
              suppression_snapshot = $6, next_attempt_at = NULL, updated_at = $7
        WHERE workspace_id = $1 AND id = $2`,
      [
        workspaceId,
        outboxId,
        attempt,
        windowExpiresAt,
        consentSnapshot,
        suppressionSnapshot,
        now.toISOString(),
      ],
    );
    return {
      kind: "send",
      outboxId,
      workspaceId,
      attempt,
      to,
      payload,
      idempotencyKey: current.idempotencyKey,
      windowExpiresAt,
      consentSnapshot,
      suppressionSnapshot,
    };
  });
}

function retryDelay(attempt: number): number {
  return Math.min(
    MAX_RETRY_DELAY_MS,
    60 * 1000 * 5 ** Math.max(0, attempt - 1),
  );
}

function deliveryFailure(error: unknown): {
  kind: StagingDeliveryFailureKind;
  code: string;
  message: string;
} {
  if (error instanceof StagingNotificationDeliveryError) {
    return { kind: error.kind, code: error.code, message: error.message };
  }
  return {
    kind: "unknown",
    code: "UNKNOWN_DELIVERY_OUTCOME",
    message: "The email delivery outcome could not be confirmed.",
  };
}

function statusFromRow(row: {
  status: OutboxStatus;
  provider_message_id: string | null;
}): StagingDispatchResult {
  if (row.status === "accepted" || row.status === "delivered") {
    return {
      status: "accepted",
      providerMessageId: row.provider_message_id ?? undefined,
      deliveryMode: "mocked",
    };
  }
  if (row.status === "failed") return { status: "failed" };
  if (row.status === "suppressed") return { status: "suppressed" };
  if (row.status === "canceled") return { status: "canceled" };
  if (row.status === "unknown") return { status: "unknown" };
  return { status: "not_due" };
}

async function completeAccepted(
  pool: Pool,
  tenant: PostgresTenantContext,
  input: { outboxId: string; attempt: number; providerMessageId: string; now: Date },
): Promise<StagingDispatchResult> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const locked = await client.query<{
      status: OutboxStatus;
      attempt_count: number;
      provider_message_id: string | null;
    }>(
      `SELECT status, attempt_count, provider_message_id
         FROM notification_outbox
        WHERE workspace_id = $1 AND id = $2
        FOR UPDATE`,
      [tenant.workspaceId, input.outboxId],
    );
    const row = locked.rows[0];
    if (!row) return { status: "missing" };
    if (row.status === "accepted" || row.status === "delivered") {
      return {
        status: "accepted",
        providerMessageId: row.provider_message_id ?? input.providerMessageId,
        deliveryMode: "mocked",
      };
    }
    if (row.status !== "sending" || row.attempt_count !== input.attempt) {
      return statusFromRow(row);
    }
    await client.query(
      `UPDATE notification_outbox
          SET status = 'accepted', provider_message_id = $3,
              accepted_at = $4, last_error_code = NULL, last_error = NULL,
              next_attempt_at = NULL, delivery_mode = 'mocked', updated_at = $4
        WHERE workspace_id = $1 AND id = $2`,
      [
        tenant.workspaceId,
        input.outboxId,
        input.providerMessageId,
        input.now.toISOString(),
      ],
    );
    await markItems(client, tenant.workspaceId, input.outboxId, "sent", input.now);
    return {
      status: "accepted",
      providerMessageId: input.providerMessageId,
      attempt: input.attempt,
      deliveryMode: "mocked",
    };
  });
}

async function completeFailed(
  pool: Pool,
  tenant: PostgresTenantContext,
  input: {
    outboxId: string;
    attempt: number;
    failure: { kind: StagingDeliveryFailureKind; code: string; message: string };
    windowExpiresAt: string;
    now: Date;
  },
): Promise<StagingDispatchResult> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const locked = await client.query<{
      status: OutboxStatus;
      attempt_count: number;
      provider_message_id: string | null;
    }>(
      `SELECT status, attempt_count, provider_message_id
         FROM notification_outbox
        WHERE workspace_id = $1 AND id = $2
        FOR UPDATE`,
      [tenant.workspaceId, input.outboxId],
    );
    const row = locked.rows[0];
    if (!row) return { status: "missing" };
    if (row.status !== "sending" || row.attempt_count !== input.attempt) {
      return statusFromRow(row);
    }
    const { failure } = input;
    if (failure.kind === "permanent") {
      await markOutbox(client, tenant.workspaceId, input.outboxId, {
        status: "failed",
        code: failure.code,
        message: failure.message,
        nextAttemptAt: null,
        now: input.now,
      });
      return { status: "failed", attempt: input.attempt, deliveryMode: "mocked" };
    }
    const deadline = new Date(input.windowExpiresAt).getTime();
    const delayMs = retryDelay(input.attempt);
    const nextAt = new Date(input.now.getTime() + delayMs);
    const retryable =
      failure.kind === "transient" || failure.kind === "unknown";
    if (
      !retryable ||
      input.attempt >= MAX_OUTBOX_ATTEMPTS ||
      nextAt.getTime() > deadline
    ) {
      await markOutbox(client, tenant.workspaceId, input.outboxId, {
        status: "unknown",
        code: failure.code,
        message: failure.message,
        nextAttemptAt: null,
        now: input.now,
      });
      return { status: "unknown", attempt: input.attempt, deliveryMode: "mocked" };
    }
    await markOutbox(client, tenant.workspaceId, input.outboxId, {
      status: "queued",
      code: failure.code,
      message: failure.message,
      nextAttemptAt: nextAt.toISOString(),
      now: input.now,
    });
    return {
      status: "unknown",
      retry: true,
      delayMs,
      attempt: input.attempt,
      deliveryMode: "mocked",
    };
  });
}

function resolveOrigin(explicit?: string): string {
  if (explicit) {
    try {
      const url = new URL(explicit);
      if (url.protocol === "http:" || url.protocol === "https:") {
        return url.origin;
      }
    } catch {
      // Fall through to configured staging origin.
    }
  }
  const staging = process.env.STAGE_AUTH_PUBLIC_URL?.trim();
  if (staging) {
    try {
      const url = new URL(staging);
      if (url.protocol === "http:" || url.protocol === "https:") {
        return url.origin;
      }
    } catch {
      // Fall through to the notification app origin.
    }
  }
  return notificationAppOrigin();
}

function resolveTestSink(
  dependencies: StagingDispatchDependencies,
): StagingTestSinkOptions | null {
  if (dependencies.testSink !== undefined) return dependencies.testSink;
  const directory =
    process.env.POSTGRES_STAGING_NOTIFICATION_TEST_DIR?.trim() ||
    process.env.STAGE_AUTH_EMAIL_TEST_DIR?.trim();
  if (!directory) return null;
  return { directory: path.resolve(/*turbopackIgnore: true*/ directory) };
}

/**
 * Dispatch one tenant-owned notification outbox row. The pre-send transaction
 * locks the current settings and outbox row and rechecks verified-address,
 * consent and suppression rules; delivery happens outside the transaction and
 * the result is fenced by the attempt counter. Only the labelled mocked double
 * is wired in this slice.
 */
export async function dispatchStagingOutbox(
  pool: Pool,
  tenant: PostgresTenantContext,
  outboxId: string,
  dependencies: StagingDispatchDependencies = {},
): Promise<StagingDispatchResult> {
  const now = dependencies.now?.() ?? new Date();
  const prepared = await prepareDispatch(pool, tenant, outboxId, now);
  if (prepared.kind === "result") return prepared.result;

  const adapter =
    dependencies.adapter ??
    createMockedStagingNotificationAdapter(resolveTestSink(dependencies));
  const email = renderNotificationEmail(
    prepared.payload,
    resolveOrigin(dependencies.origin),
    {
      confirmPath: "/stage/verify-notification",
      unsubscribePath: "/stage/unsubscribe",
      radarPath: "/stage/profile",
    },
  );
  try {
    const accepted = await adapter.send({
      to: prepared.to,
      subject: email.subject,
      text: email.text,
      html: email.html,
      idempotencyKey: prepared.idempotencyKey,
      outboxId: prepared.outboxId,
      kind: prepared.payload.kind,
    });
    return await completeAccepted(pool, tenant, {
      outboxId: prepared.outboxId,
      attempt: prepared.attempt,
      providerMessageId: accepted.id,
      now,
    });
  } catch (error) {
    return completeFailed(pool, tenant, {
      outboxId: prepared.outboxId,
      attempt: prepared.attempt,
      failure: deliveryFailure(error),
      windowExpiresAt: prepared.windowExpiresAt,
      now,
    });
  }
}
