import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { ProviderError, type BudgetGuard } from "@/integrations/provider-types";
import {
  discoverConnector,
  type DiscoveredConnector,
} from "@/integrations/gateway";
import { createGatewaySend } from "@/integrations/provider-http";
import { reconcileUsage, reserveUsage } from "@/integrations/usage";
import { resendFactory, type ResendAdapter } from "@/integrations/resend";
import { getProviderPolicy, providerReadyForUnattended } from "@/modules/discovery/settings";
import { decryptSensitive, encryptSensitive, normalizeEmailAddress } from "@/modules/notifications/address";
import { evaluateNotificationEligibility } from "@/modules/notifications/eligibility";
import {
  freezeDigestOutbox,
  getOutbox,
  type FrozenPayload,
  type NotificationItemPayload,
  type OutboxRecord,
} from "@/modules/notifications/outbox";
import { getNotificationSettings } from "@/modules/notifications/settings";
import { getResendSenderConfig, notificationAppOrigin, type ResendSenderConfig } from "@/modules/resend/config";

const MAX_ATTEMPTS = 5;
const IDEMPOTENCY_WINDOW_MS = 24 * 60 * 60 * 1000;

export type DispatchStatus =
  | "accepted"
  | "failed"
  | "canceled"
  | "suppressed"
  | "unknown"
  | "not_due"
  | "missing";

export interface DispatchResult {
  status: DispatchStatus;
  retry?: boolean;
  delayMs?: number;
  providerMessageId?: string;
}

export interface DispatchDependencies {
  now?: () => Date;
  adapter?: ResendAdapter | null;
  config?: ResendSenderConfig;
  resolveConnector?: typeof discoverConnector;
  budget?: BudgetGuard;
  appOrigin?: string;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeExternalUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

const TRACK_LABEL: Record<string, string> = {
  career: "Career",
  client: "Client Acquisition",
  project: "Project",
};

function authenticatedRadarLink(
  origin: string,
  opportunityId?: string,
  radarPath = "/workspace/radar",
): string {
  const url = new URL(radarPath, origin);
  if (opportunityId) url.searchParams.set("opportunity", opportunityId);
  return url.toString();
}

function renderItem(
  item: NotificationItemPayload,
  origin: string,
  textLines: string[],
  htmlLines: string[],
  radarPath: string,
): void {
  const typeLabels = item.trackTypes.map((type) => TRACK_LABEL[type] ?? type).join(", ") || "Opportunity";
  textLines.push(`Opportunity: ${item.title}`);
  textLines.push(`Type: ${typeLabels}`);
  textLines.push(`Match reasons: ${item.matchReasons.join(" ")}`);
  textLines.push(`Source: ${item.source.provider} (${item.source.availability})`);
  textLines.push(`Uncertainty: ${item.source.uncertainty}`);
  textLines.push(`View in Radar: ${authenticatedRadarLink(origin, item.opportunityId, radarPath)}`);
  if (safeExternalUrl(item.source.url)) textLines.push(`Source link: ${item.source.url}`);

  htmlLines.push(`<h2>${escapeHtml(item.title)}</h2>`);
  htmlLines.push(`<p><strong>Type:</strong> ${escapeHtml(typeLabels)}</p>`);
  htmlLines.push(
    `<p><strong>Match reasons:</strong></p><ul>${item.matchReasons
      .map((reason) => `<li>${escapeHtml(reason)}</li>`)
      .join("")}</ul>`,
  );
  htmlLines.push(
    `<p><strong>Source:</strong> ${escapeHtml(item.source.provider)} (${escapeHtml(item.source.availability)})</p>`,
  );
  htmlLines.push(`<p><strong>Uncertainty:</strong> ${escapeHtml(item.source.uncertainty)}</p>`);
  htmlLines.push(
    `<p><a href="${escapeHtml(authenticatedRadarLink(origin, item.opportunityId, radarPath))}">View this opportunity in Radar</a></p>`,
  );
  const source = safeExternalUrl(item.source.url);
  if (source) htmlLines.push(`<p><a href="${escapeHtml(source)}">Open the source page</a></p>`);
}

export interface RenderNotificationPaths {
  confirmPath?: string;
  unsubscribePath?: string;
  radarPath?: string;
}

export function renderNotificationEmail(
  payload: FrozenPayload,
  origin: string,
  paths: RenderNotificationPaths = {},
): RenderedEmail {
  const textLines: string[] = [];
  const htmlLines: string[] = [];
  if (payload.kind === "verification") {
    const link = new URL(paths.confirmPath ?? "/confirm-email", origin);
    link.searchParams.set("token", payload.token);
    textLines.push("Confirm this owner email address for Prospect Radar:");
    textLines.push(link.toString());
    textLines.push("This link expires in one hour and can be used once.");
    htmlLines.push("<h1>Confirm your Prospect Radar email address</h1>");
    htmlLines.push(`<p><a href="${escapeHtml(link.toString())}">Verify this address</a></p>`);
    htmlLines.push("<p>This link expires in one hour and can be used once.</p>");
    return {
      subject: "Verify your Prospect Radar email address",
      text: textLines.join("\n\n"),
      html: htmlLines.join(""),
    };
  }
  if (payload.kind === "test") {
    const text = "This is a test message for your verified Prospect Radar owner address.";
    return {
      subject: "Prospect Radar test email",
      text,
      html: `<p>${escapeHtml(text)}</p><p>Your alert preferences and delivery settings are ready for a controlled check.</p>`,
    };
  }
  if (payload.kind === "alert") {
    textLines.push("A qualified opportunity matches your saved alert preferences.");
    htmlLines.push("<h1>A qualified opportunity matches your saved alert preferences.</h1>");
    renderItem(
      payload.item,
      origin,
      textLines,
      htmlLines,
      paths.radarPath ?? "/workspace/radar",
    );
  } else {
    textLines.push("Your opportunity digest contains newly qualified matches.");
    htmlLines.push("<h1>Your opportunity digest</h1>");
    for (const item of payload.items) {
      renderItem(
        item,
        origin,
        textLines,
        htmlLines,
        paths.radarPath ?? "/workspace/radar",
      );
    }
  }
  const unsubscribe = new URL(paths.unsubscribePath ?? "/unsubscribe", origin);
  unsubscribe.searchParams.set("token", payload.unsubscribeToken);
  textLines.push(`Turn off opportunity emails: ${unsubscribe.toString()}`);
  htmlLines.push(`<p><a href="${escapeHtml(unsubscribe.toString())}">Turn off opportunity emails</a></p>`);
  htmlLines.push("<p>Your in-app Radar remains available when email alerts are off.</p>");
  const subject =
    payload.kind === "alert"
      ? `New opportunity: ${payload.item.title}`.slice(0, 180)
      : `Prospect Radar digest: ${payload.items.length} match${payload.items.length === 1 ? "" : "es"}`;
  return { subject, text: textLines.join("\n\n"), html: htmlLines.join("") };
}

function decryptPayload(record: OutboxRecord): FrozenPayload | null {
  try {
    const payload = JSON.parse(decryptSensitive(record.payloadEncrypted)) as FrozenPayload;
    return payload?.version === 1 ? payload : null;
  } catch {
    return null;
  }
}

function updateStatus(
  sqlite: Database.Database,
  outboxId: string,
  input: {
    status: string;
    code?: string | null;
    message?: string | null;
    nextAttemptAt?: string | null;
    providerMessageId?: string | null;
    acceptedAt?: string | null;
    windowExpiresAt?: string | null;
    now: Date;
  },
): void {
  sqlite
    .prepare(
      `UPDATE notification_outbox
       SET status = ?, last_error_code = ?, last_error = ?, next_attempt_at = ?,
           provider_message_id = COALESCE(?, provider_message_id),
           accepted_at = COALESCE(?, accepted_at),
           window_expires_at = COALESCE(?, window_expires_at), updated_at = ?
       WHERE id = ?`,
    )
    .run(
      input.status,
      input.code ?? null,
      input.message ?? null,
      input.nextAttemptAt ?? null,
      input.providerMessageId ?? null,
      input.acceptedAt ?? null,
      input.windowExpiresAt ?? null,
      input.now.toISOString(),
      outboxId,
    );
}

function markItems(sqlite: Database.Database, outboxId: string, status: string, now: Date): void {
  sqlite
    .prepare(
      `UPDATE notification_items SET status = ?, updated_at = ?
       WHERE id IN (SELECT item_id FROM notification_outbox_items WHERE outbox_id = ?)`,
    )
    .run(status, now.toISOString(), outboxId);
}

function retryDelay(attempt: number): number {
  return Math.min(2 * 60 * 60 * 1000, 60 * 1000 * 5 ** Math.max(0, attempt - 1));
}

function cancellationReason(
  sqlite: Database.Database,
  outbox: OutboxRecord,
  payload: FrozenPayload,
  now: Date,
): string | null {
  const settings = getNotificationSettings(sqlite, outbox.workspaceId);
  if (!settings.addressHash || settings.addressHash !== payload.addressHash) return "ADDRESS_CHANGED";
  if (payload.kind === "verification") {
    return settings.addressStatus === "pending" ? null : "VERIFICATION_NO_LONGER_PENDING";
  }
  if (payload.kind === "test") {
    return settings.addressStatus === "verified" ? null : "EMAIL_NOT_VERIFIED";
  }
  if (settings.addressStatus !== "verified") return "EMAIL_NOT_VERIFIED";
  if (!settings.consent) return "CONSENT_REVOKED";
  if (settings.suppressed) return "EMAIL_SUPPRESSED";
  return null;
}

function refreshEligibleItems(
  sqlite: Database.Database,
  outbox: OutboxRecord,
  payload: FrozenPayload,
  now: Date,
): { payload: FrozenPayload; removed: number } {
  if (payload.kind !== "alert" && payload.kind !== "digest") return { payload, removed: 0 };
  const items = payload.kind === "alert" ? [payload.item] : payload.items;
  const stillEligible = items.filter(
    (item) =>
      evaluateNotificationEligibility(sqlite, {
        workspaceId: outbox.workspaceId,
        opportunityId: item.opportunityId,
        now,
      }).eligible,
  );
  const removed = items.length - stillEligible.length;
  const removedIds = items
    .filter((item) => !stillEligible.includes(item))
    .map((item) => item.itemId)
    .filter((itemId): itemId is string => Boolean(itemId));
  for (const itemId of removedIds) {
    sqlite
      .prepare(
        `UPDATE notification_items SET status = 'canceled', updated_at = ?
         WHERE id = ? AND status IN ('queued', 'queued_digest')`,
      )
      .run(now.toISOString(), itemId);
  }
  if (payload.kind === "alert") {
    return { payload, removed: stillEligible.length === 1 ? 0 : 1 };
  }
  return { payload: { ...payload, items: stillEligible }, removed };
}

function budgetForOutbox(sqlite: Database.Database, outbox: OutboxRecord): BudgetGuard {
  const keys = new Map<string, string>();
  return {
    reserve(key, operation, maximum) {
      const reservationKey = `email:${outbox.workspaceId}:${outbox.id}:${crypto.randomUUID()}:${key}`;
      keys.set(key, reservationKey);
      const reserved = reserveUsage(sqlite, {
        workspaceId: outbox.workspaceId,
        provider: "resend",
        operation,
        unitType: "request",
        maxUnits: maximum,
        reservationKey,
      });
      if (!reserved.ok) throw new ProviderError("BUDGET_EXHAUSTED", reserved.message);
    },
    reconcile(key, actual) {
      const reservationKey = keys.get(key);
      if (reservationKey) reconcileUsage(sqlite, reservationKey, actual);
    },
  };
}

async function resolveAdapter(
  sqlite: Database.Database,
  outbox: OutboxRecord,
  dependencies: DispatchDependencies,
  now: Date,
): Promise<{ adapter: ResendAdapter | null; reason: string | null; config: ResendSenderConfig }> {
  const config = dependencies.config ?? getResendSenderConfig();
  if (dependencies.adapter !== undefined) return { adapter: dependencies.adapter, reason: null, config };
  if (!config.configured || !config.approvedDomain || !config.fromAddress) {
    return { adapter: null, reason: "SENDER_NOT_CONFIGURED", config };
  }
  const policy = getProviderPolicy(sqlite, outbox.workspaceId, "resend");
  if (!policy) return { adapter: null, reason: "PROVIDER_NOT_READY", config };
  const readiness = providerReadyForUnattended(policy, now);
  if (readiness || !policy.allowedOperations.includes("send")) {
    return { adapter: null, reason: "PROVIDER_NOT_READY", config };
  }
  if (!policy.limits.request) return { adapter: null, reason: "BUDGET_NOT_CONFIGURED", config };
  const connector = await (dependencies.resolveConnector ?? discoverConnector)("resend");
  if (connector.state !== "connected" || !connector.baseUrl) {
    return { adapter: null, reason: "PROVIDER_NOT_CONNECTED", config };
  }
  const adapter = resendFactory({
    available: true,
    domain: config.approvedDomain,
    fromAddress: config.fromAddress,
    send: createGatewaySend({ ...connector, baseUrl: connector.baseUrl }),
    budget: dependencies.budget ?? budgetForOutbox(sqlite, outbox),
  });
  return { adapter, reason: adapter ? null : "SENDER_NOT_CONFIGURED", config };
}

function providerFailure(error: unknown): {
  kind: "transient" | "unknown" | "permanent";
  code: string;
  message: string;
} {
  if (error instanceof ProviderError) {
    if (error.code === "RATE_LIMITED") {
      return { kind: "transient", code: error.code, message: "The email provider rate limit was reached." };
    }
    if (error.code === "TIMEOUT" || error.code === "INVALID_RESPONSE" || error.code === "PROVIDER_UNAVAILABLE") {
      return { kind: "unknown", code: error.code, message: "The email provider outcome could not be confirmed." };
    }
    return { kind: "permanent", code: error.code, message: "The email provider rejected this message." };
  }
  return { kind: "unknown", code: "UNKNOWN_PROVIDER_OUTCOME", message: "The email provider outcome could not be confirmed." };
}

export async function dispatchOutbox(
  sqlite: Database.Database,
  outboxId: string,
  dependencies: DispatchDependencies = {},
): Promise<DispatchResult> {
  const now = dependencies.now?.() ?? new Date();
  let outbox = getOutbox(sqlite, outboxId);
  if (!outbox) return { status: "missing" };
  if (outbox.status === "accepted" || outbox.status === "delivered") {
    return { status: "accepted", providerMessageId: outbox.providerMessageId ?? undefined };
  }
  if (outbox.status === "failed" || outbox.status === "suppressed" || outbox.status === "canceled") {
    return { status: outbox.status === "failed" ? "failed" : outbox.status === "suppressed" ? "suppressed" : "canceled" };
  }
  if (outbox.status === "scheduled") {
    if (outbox.nextAttemptAt && new Date(outbox.nextAttemptAt).getTime() > now.getTime()) {
      return { status: "not_due" };
    }
    const frozen = freezeDigestOutbox(sqlite, outboxId, now);
    outbox = getOutbox(sqlite, outboxId);
    if (!outbox) return { status: "missing" };
    if (!frozen || !outbox.payloadEncrypted) return { status: "canceled" };
  }

  let payload = decryptPayload(outbox);
  if (!payload) {
    updateStatus(sqlite, outboxId, {
      status: "failed",
      code: "INVALID_OUTBOX_PAYLOAD",
      message: "The queued email could not be read.",
      now,
    });
    return { status: "failed" };
  }

  const cancellation = cancellationReason(sqlite, outbox, payload, now);
  if (cancellation) {
    const terminal = outbox.attemptCount > 0 ? "unknown" : "canceled";
    updateStatus(sqlite, outboxId, {
      status: terminal,
      code: cancellation,
      message: "The message was not sent because current notification settings no longer allow it.",
      now,
    });
    if (terminal === "canceled") markItems(sqlite, outboxId, "canceled", now);
    return { status: terminal };
  }

  const refreshed = refreshEligibleItems(sqlite, outbox, payload, now);
  if (refreshed.removed > 0) {
    if (outbox.attemptCount > 0) {
      // A prior attempt may have reached the provider. Keep the frozen payload
      // and key unchanged, and pause instead of retrying different content.
      updateStatus(sqlite, outboxId, {
        status: "unknown",
        code: "OPPORTUNITY_NO_LONGER_ELIGIBLE",
        message: "The opportunity rules changed after an uncertain delivery attempt. Reconcile before sending again.",
        now,
      });
      return { status: "unknown" };
    }
    const nextPayload = refreshed.payload;
    if (nextPayload.kind === "alert" || (nextPayload.kind === "digest" && nextPayload.items.length === 0)) {
      updateStatus(sqlite, outboxId, {
        status: "canceled",
        code: "OPPORTUNITY_NO_LONGER_ELIGIBLE",
        message: "The opportunity is no longer eligible under the saved alert rules.",
        now,
      });
      markItems(sqlite, outboxId, "canceled", now);
      return { status: "canceled" };
    }
    payload = nextPayload;
    const encrypted = encryptSensitive(JSON.stringify(payload));
    sqlite
      .prepare(
        `UPDATE notification_outbox SET payload_encrypted = ?, payload_hash = ?, updated_at = ? WHERE id = ?`,
      )
      .run(
        encrypted,
        crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex"),
        now.toISOString(),
        outboxId,
      );
  }

  if (outbox.attemptCount > 0) {
    const windowExpired = !outbox.windowExpiresAt || new Date(outbox.windowExpiresAt).getTime() <= now.getTime();
    const config = dependencies.config ?? getResendSenderConfig();
    if (windowExpired) {
      updateStatus(sqlite, outboxId, {
        status: "unknown",
        code: "IDEMPOTENCY_WINDOW_EXPIRED",
        message: "The provider outcome is uncertain and the idempotency window has closed. Reconcile before sending again.",
        now,
      });
      return { status: "unknown" };
    }
    if (!config.idempotencyForwardingVerified) {
      updateStatus(sqlite, outboxId, {
        status: "unknown",
        code: "IDEMPOTENCY_NOT_VERIFIED",
        message: "Automatic retry is paused until gateway idempotency forwarding is verified.",
        now,
      });
      return { status: "unknown" };
    }
    if (outbox.attemptCount >= MAX_ATTEMPTS) {
      updateStatus(sqlite, outboxId, {
        status: "unknown",
        code: "RETRY_LIMIT",
        message: "Automatic retries are paused for reconciliation.",
        now,
      });
      return { status: "unknown" };
    }
  }

  const settings = getNotificationSettings(sqlite, outbox.workspaceId);
  const to = normalizeEmailAddress(settings.email);
  if (!to) {
    updateStatus(sqlite, outboxId, {
      status: "failed",
      code: "RECIPIENT_UNAVAILABLE",
      message: "The verified owner address is unavailable.",
      now,
    });
    return { status: "failed" };
  }

  const resolved = await resolveAdapter(sqlite, outbox, dependencies, now);
  if (!resolved.adapter) {
    updateStatus(sqlite, outboxId, {
      status: "failed",
      code: resolved.reason ?? "PROVIDER_NOT_READY",
      message: "Email sending is not ready. Check the sender configuration and request budget.",
      now,
    });
    return { status: "failed" };
  }

  const attempt = outbox.attemptCount + 1;
  const windowExpiresAt =
    outbox.windowExpiresAt ?? new Date(now.getTime() + IDEMPOTENCY_WINDOW_MS).toISOString();
  sqlite
    .prepare(
      `UPDATE notification_outbox
       SET status = 'sending', attempt_count = ?, window_expires_at = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(attempt, windowExpiresAt, now.toISOString(), outboxId);

  const email = renderNotificationEmail(payload, dependencies.appOrigin ?? notificationAppOrigin());
  try {
    const accepted = await resolved.adapter.send({
      to,
      subject: email.subject,
      text: email.text,
      html: email.html,
      idempotencyKey: outbox.idempotencyKey,
    });
    updateStatus(sqlite, outboxId, {
      status: "accepted",
      code: null,
      message: null,
      providerMessageId: accepted.id,
      acceptedAt: now.toISOString(),
      now,
    });
    markItems(sqlite, outboxId, "sent", now);
    return { status: "accepted", providerMessageId: accepted.id };
  } catch (error) {
    const failure = providerFailure(error);
    if (failure.kind === "permanent") {
      updateStatus(sqlite, outboxId, {
        status: "failed",
        code: failure.code,
        message: failure.message,
        now,
      });
      return { status: "failed" };
    }
    const retryable = failure.kind === "transient" || resolved.config.idempotencyForwardingVerified;
    const deadline = new Date(windowExpiresAt).getTime();
    const delay = retryDelay(attempt);
    const nextAt = new Date(now.getTime() + delay);
    if (!retryable || attempt >= MAX_ATTEMPTS || nextAt.getTime() > deadline) {
      updateStatus(sqlite, outboxId, {
        status: "unknown",
        code: failure.code,
        message: failure.message,
        now,
      });
      return { status: "unknown" };
    }
    updateStatus(sqlite, outboxId, {
      status: "queued",
      code: failure.code,
      message: failure.message,
      nextAttemptAt: nextAt.toISOString(),
      now,
    });
    return { status: "unknown", retry: true, delayMs: delay };
  }
}

// Kept for compatibility with code that only needs the safety property.
export function dispatchWithIdempotency(key: string, available: boolean): { sent: boolean; idempotencyKey: string } {
  return { sent: available, idempotencyKey: key };
}
