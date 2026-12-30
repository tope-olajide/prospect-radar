import type Database from "better-sqlite3";
import { getProviderPolicy, PROVIDER_CATALOG, providerReadyForUnattended } from "@/modules/discovery/settings";
import {
  cancelPendingAlerts,
  listNotificationDeliveries,
  queueTestEmail,
  queueVerificationEmail,
} from "@/modules/notifications/outbox";
import {
  beginAddressChange,
  ensureNotificationSettings,
  getNotificationSettings,
  markAddressVerified,
  NotificationValidationError,
  saveNotificationPreferences,
  type NotificationSettings,
} from "@/modules/notifications/settings";
import {
  consumeVerificationToken,
  countRecentTokens,
  findUnsubscribeToken,
  issueOpaqueToken,
} from "@/modules/notifications/tokens";
import { dispatchOutbox, type DispatchDependencies } from "@/modules/resend/dispatch";
import { getResendSenderConfig } from "@/modules/resend/config";

const VERIFICATION_REQUEST_LIMIT = 5;
const VERIFICATION_WINDOW_MS = 60 * 60 * 1000;
const TEST_EMAIL_LIMIT = 3;
const TEST_EMAIL_WINDOW_MS = 24 * 60 * 60 * 1000;

export function publicNotificationSettings(settings: NotificationSettings) {
  return {
    email: settings.email,
    addressStatus: settings.addressStatus,
    verifiedAt: settings.verifiedAt,
    consent: settings.consent,
    consentAt: settings.consentAt,
    trackIds: settings.trackIds,
    minFit: settings.minFit,
    exclusions: settings.exclusions,
    cadence: settings.cadence,
    timezone: settings.timezone,
    suppressed: settings.suppressed,
    suppressionReason: settings.suppressionReason,
    nextDigestAt: settings.nextDigestAt,
    lastDigestAt: settings.lastDigestAt,
  };
}

function notificationAddressState(
  sqlite: Database.Database,
  workspaceId: string,
  settings: NotificationSettings,
  now = new Date(),
): "unset" | "pending" | "verified" | "expired" | "suppressed" {
  if (settings.suppressed) return "suppressed";
  if (settings.addressStatus === "verified") return "verified";
  if (settings.addressStatus !== "pending" || !settings.addressHash) return "unset";
  const token = sqlite
    .prepare(
      `SELECT expires_at FROM verification_tokens
       WHERE workspace_id = ? AND address_hash = ? AND purpose = 'verification'
         AND used_at IS NULL AND revoked_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get(workspaceId, settings.addressHash) as { expires_at: string } | undefined;
  return token && Date.parse(token.expires_at) > now.getTime() ? "pending" : "expired";
}

export function getNotificationOverview(sqlite: Database.Database, workspaceId: string) {
  const settings = getNotificationSettings(sqlite, workspaceId);
  const senderConfig = getResendSenderConfig();
  const policy = getProviderPolicy(sqlite, workspaceId, "resend");
  const providerReady = policy ? providerReadyForUnattended(policy) : "Provider is not configured";
  const tracks = sqlite
    .prepare(
      `SELECT t.id, t.type, t.active FROM tracks t JOIN profiles p ON p.id = t.profile_id
       WHERE p.workspace_id = ? ORDER BY t.type`,
    )
    .all(workspaceId) as { id: string; type: string; active: string }[];
  return {
    settings: {
      ...publicNotificationSettings(settings),
      addressState: notificationAddressState(sqlite, workspaceId, settings),
    },
    sender: {
      configured: senderConfig.configured && providerReady === null,
      fromAddress: senderConfig.fromAddress,
      approvedDomain: senderConfig.approvedDomain,
      webhookConfigured: senderConfig.webhookConfigured,
      idempotencyForwardingVerified: senderConfig.idempotencyForwardingVerified,
      providerReady: providerReady === null,
      reason:
        !senderConfig.configured
          ? senderConfig.reason
          : providerReady ?? "Sender and request budget are ready.",
    },
    tracks: tracks.map((track) => ({
      id: track.id,
      type: track.type,
      active: track.active === "1",
    })),
    deliveries: listNotificationDeliveries(sqlite, workspaceId),
    catalog: PROVIDER_CATALOG.find((entry) => entry.provider === "resend") ?? null,
  };
}

export function requestVerificationEmail(
  sqlite: Database.Database,
  workspaceId: string,
  addressInput: unknown,
  now = new Date(),
): { settings: NotificationSettings; addressChanged: boolean; outboxId: string } {
  return sqlite.transaction(() => {
    const begin = beginAddressChange(sqlite, workspaceId, addressInput, now);
    if (begin.addressChanged) {
      cancelPendingAlerts(
        sqlite,
        workspaceId,
        "ADDRESS_CHANGED",
        "Pending alerts were canceled because the owner address changed.",
        now,
      );
    }
    if (countRecentTokens(sqlite, workspaceId, begin.addressHash, "verification", VERIFICATION_WINDOW_MS, now) >= VERIFICATION_REQUEST_LIMIT) {
      throw new NotificationValidationError(
        "RATE_LIMITED",
        "Too many verification requests. Wait before requesting another email.",
      );
    }
    const issued = issueOpaqueToken(sqlite, {
      workspaceId,
      addressHash: begin.addressHash,
      purpose: "verification",
      now,
    });
    const outboxId = queueVerificationEmail(sqlite, {
      workspaceId,
      addressHash: begin.addressHash,
      token: issued.token,
      now,
    });
    return {
      settings: getNotificationSettings(sqlite, workspaceId),
      addressChanged: begin.addressChanged,
      outboxId,
    };
  }).immediate();
}

export function confirmVerificationEmail(
  sqlite: Database.Database,
  token: string,
  now = new Date(),
): NotificationSettings {
  const consumed = consumeVerificationToken(sqlite, token, now);
  if (!consumed) {
    throw new NotificationValidationError("TOKEN_INVALID", "This verification link is invalid or has expired.");
  }
  const verified = markAddressVerified(sqlite, consumed.workspaceId, consumed.addressHash, now);
  if (!verified) {
    throw new NotificationValidationError("TOKEN_INVALID", "This verification link is no longer valid for the current address.");
  }
  sqlite
    .prepare(
      `UPDATE verification_tokens SET used_at = ?
       WHERE workspace_id = ? AND address_hash = ? AND purpose = 'verification'
         AND used_at IS NULL AND id <> ?`,
    )
    .run(now.toISOString(), consumed.workspaceId, consumed.addressHash, consumed.tokenId);
  return verified;
}

export function updateNotificationPreferences(
  sqlite: Database.Database,
  workspaceId: string,
  input: {
    trackIds?: unknown;
    minFit?: unknown;
    exclusions?: unknown;
    cadence?: unknown;
    timezone?: unknown;
    consent?: unknown;
  },
  now = new Date(),
): NotificationSettings {
  const settings = saveNotificationPreferences(sqlite, workspaceId, input, now);
  if (input.consent === false) {
    cancelPendingAlerts(
      sqlite,
      workspaceId,
      "CONSENT_REVOKED",
      "Pending alerts were canceled after opportunity emails were turned off.",
      now,
    );
  }
  return settings;
}

export function unsubscribeWithToken(
  sqlite: Database.Database,
  token: string,
  now = new Date(),
): { settings: NotificationSettings; canceled: number } {
  const found = findUnsubscribeToken(sqlite, token, now);
  if (!found) throw new NotificationValidationError("TOKEN_INVALID", "This unsubscribe link is invalid or has expired.");
  return sqlite.transaction(() => {
    ensureNotificationSettings(sqlite, found.workspaceId);
    sqlite
      .prepare(
        `UPDATE notification_settings
         SET consent = 0, consent_at = NULL, next_digest_at = NULL, updated_at = ?
         WHERE workspace_id = ?`,
      )
      .run(now.toISOString(), found.workspaceId);
    const canceled = cancelPendingAlerts(
      sqlite,
      found.workspaceId,
      "UNSUBSCRIBED",
      "Pending opportunity emails were canceled at the owner's request.",
      now,
    );
    return { settings: getNotificationSettings(sqlite, found.workspaceId), canceled };
  }).immediate();
}

export function previewUnsubscribeToken(
  sqlite: Database.Database,
  token: string,
  now = new Date(),
): { valid: boolean; consent: boolean } {
  const found = findUnsubscribeToken(sqlite, token, now);
  if (!found) return { valid: false, consent: false };
  const settings = getNotificationSettings(sqlite, found.workspaceId);
  return {
    valid: settings.addressHash === found.addressHash,
    consent: settings.consent,
  };
}

export async function sendControlledTestEmail(
  sqlite: Database.Database,
  workspaceId: string,
  now = new Date(),
  dependencies: DispatchDependencies = {},
): Promise<{
  status: "accepted" | "queued" | "failed";
  message: string;
}> {
  const settings = getNotificationSettings(sqlite, workspaceId);
  if (settings.addressStatus !== "verified" || !settings.addressHash) {
    throw new NotificationValidationError(
      "EMAIL_NOT_VERIFIED",
      "Verify the owner email address before sending a test message.",
    );
  }
  if (settings.suppressed) {
    throw new NotificationValidationError(
      "EMAIL_SUPPRESSED",
      "This address is suppressed after a delivery problem.",
    );
  }
  const since = new Date(now.getTime() - TEST_EMAIL_WINDOW_MS).toISOString();
  const count = sqlite
    .prepare(
      "SELECT COUNT(*) AS count FROM notification_outbox WHERE workspace_id = ? AND purpose = 'test' AND created_at >= ?",
    )
    .get(workspaceId, since) as { count: number };
  if (Number(count.count) >= TEST_EMAIL_LIMIT) {
    throw new NotificationValidationError(
      "QUOTA_EXHAUSTED",
      "The test email quota is exhausted. Try again later.",
    );
  }
  const outboxId = queueTestEmail(sqlite, {
    workspaceId,
    addressHash: settings.addressHash,
    now,
  });
  const result = await dispatchOutbox(sqlite, outboxId, { ...dependencies, now: () => now });
  if (result.status === "accepted") {
    return { status: "accepted", message: "The provider accepted the test email. Delivery is not confirmed yet." };
  }
  if (result.retry) {
    return { status: "queued", message: "The provider outcome is uncertain. The same message will be retried safely." };
  }
  return { status: "failed", message: "The test email was not accepted. Review sender readiness and delivery history." };
}

export function verifyAddressWithoutConsent(sqlite: Database.Database, workspaceId: string): boolean {
  const settings = getNotificationSettings(sqlite, workspaceId);
  return settings.addressStatus === "verified" && !settings.consent;
}
