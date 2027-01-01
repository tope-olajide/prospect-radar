import crypto from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  withPostgresContext,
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
} from "@/modules/notifications/model";
import {
  isValidTimeZone,
  nextDigestAt,
  type NotificationCadence,
} from "@/modules/notifications/schedule";
import {
  NotificationValidationError,
  type AddressStatus,
  type NotificationSettings,
} from "@/modules/notifications/model";

const VERIFICATION_REQUEST_LIMIT = 5;
const VERIFICATION_WINDOW_MS = 60 * 60 * 1000;
const TEST_EMAIL_LIMIT = 3;
const TEST_EMAIL_WINDOW_MS = 24 * 60 * 60 * 1000;
const RETRY_WINDOW_MS = 24 * 60 * 60 * 1000;

export type StagingTokenPurpose = "verification" | "unsubscribe";

type SettingsRow = {
  workspace_id: string;
  address_encrypted: string | null;
  address_hash: string | null;
  address_status: AddressStatus;
  verified_at: Date | null;
  consent: boolean;
  consent_at: Date | null;
  track_ids_json: unknown;
  min_fit: number;
  exclusions_json: unknown;
  cadence: NotificationCadence;
  timezone: string;
  suppressed: boolean;
  suppression_reason: string | null;
  last_digest_at: Date | null;
  next_digest_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

export type StagingOutboxDetail = {
  id: string;
  workspaceId: string;
  purpose: OutboxPurpose;
  recipientHash: string | null;
  status: OutboxStatus;
  attemptCount: number;
  nextAttemptAt: string | null;
  windowExpiresAt: string | null;
  lastErrorCode: string | null;
  lastError: string | null;
  providerMessageId: string | null;
  acceptedAt: string | null;
  deliveredAt: string | null;
  deliveryMode: "mocked" | "live" | null;
  consentSnapshot: string;
  suppressionSnapshot: string;
  createdAt: string;
  updatedAt: string;
};

type OutboxRow = {
  id: string;
  workspace_id: string;
  purpose: OutboxPurpose;
  recipient_ref: string;
  recipient_hash: string | null;
  payload_encrypted: string;
  payload_hash: string;
  idempotency_key: string;
  status: OutboxStatus;
  attempt_count: number;
  next_attempt_at: Date | null;
  window_expires_at: Date | null;
  last_error_code: string | null;
  last_error: string | null;
  provider_message_id: string | null;
  accepted_at: Date | null;
  delivered_at: Date | null;
  last_event_at: Date | null;
  delivery_mode: "mocked" | "live" | null;
  consent_snapshot: string;
  suppression_snapshot: string;
  created_at: Date;
  updated_at: Date;
};

function iso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function stringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === "string");
  }
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed)
        ? parsed.filter((entry): entry is string => typeof entry === "string")
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

function toSettings(row: SettingsRow): NotificationSettings {
  let email: string | null = null;
  if (row.address_encrypted) {
    try {
      email = decryptSensitive(row.address_encrypted);
    } catch {
      email = null;
    }
  }
  return {
    workspaceId: row.workspace_id,
    email,
    addressHash: row.address_hash,
    addressStatus: row.address_status,
    verifiedAt: iso(row.verified_at),
    consent: Boolean(row.consent),
    consentAt: iso(row.consent_at),
    trackIds: stringArray(row.track_ids_json),
    minFit: Number(row.min_fit),
    exclusions: stringArray(row.exclusions_json),
    cadence: row.cadence,
    timezone: row.timezone,
    suppressed: Boolean(row.suppressed),
    suppressionReason: row.suppression_reason,
    lastDigestAt: iso(row.last_digest_at),
    nextDigestAt: iso(row.next_digest_at),
    createdAt: iso(row.created_at) ?? new Date().toISOString(),
    updatedAt: iso(row.updated_at) ?? new Date().toISOString(),
  };
}

function toOutboxDetail(row: OutboxRow): StagingOutboxDetail {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    purpose: row.purpose,
    recipientHash: row.recipient_hash,
    status: row.status,
    attemptCount: row.attempt_count,
    nextAttemptAt: iso(row.next_attempt_at),
    windowExpiresAt: iso(row.window_expires_at),
    lastErrorCode: row.last_error_code,
    lastError: row.last_error,
    providerMessageId: row.provider_message_id,
    acceptedAt: iso(row.accepted_at),
    deliveredAt: iso(row.delivered_at),
    deliveryMode: row.delivery_mode,
    consentSnapshot: row.consent_snapshot,
    suppressionSnapshot: row.suppression_snapshot,
    createdAt: iso(row.created_at) ?? new Date().toISOString(),
    updatedAt: iso(row.updated_at) ?? new Date().toISOString(),
  };
}

export function publicStagingNotificationSettings(settings: NotificationSettings) {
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

function defaultSettings(workspaceId: string, timezone = "UTC"): NotificationSettings {
  const now = new Date().toISOString();
  return {
    workspaceId,
    email: null,
    addressHash: null,
    addressStatus: "unset",
    verifiedAt: null,
    consent: false,
    consentAt: null,
    trackIds: [],
    minFit: 60,
    exclusions: [],
    cadence: "immediate",
    timezone,
    suppressed: false,
    suppressionReason: null,
    lastDigestAt: null,
    nextDigestAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

async function profileTimezone(client: PoolClient, workspaceId: string): Promise<string> {
  const result = await client.query<{ timezone: string | null }>(
    "SELECT timezone FROM profiles WHERE workspace_id = $1 LIMIT 1",
    [workspaceId],
  );
  const value = result.rows[0]?.timezone;
  return value && isValidTimeZone(value) ? value : "UTC";
}

export async function ensureStagingNotificationSettings(
  client: PoolClient,
  workspaceId: string,
): Promise<void> {
  const existing = await client.query(
    "SELECT 1 FROM notification_settings WHERE workspace_id = $1",
    [workspaceId],
  );
  if (existing.rows[0]) return;
  const timezone = await profileTimezone(client, workspaceId);
  await client.query(
    `INSERT INTO notification_settings
       (workspace_id, address_status, track_ids_json, min_fit, exclusions_json,
        cadence, timezone, created_at, updated_at)
     VALUES ($1, 'unset', '[]'::jsonb, 60, '[]'::jsonb, 'immediate', $2, now(), now())
     ON CONFLICT (workspace_id) DO NOTHING`,
    [workspaceId, timezone],
  );
}

export async function getStagingNotificationSettings(
  pool: Pool,
  tenant: PostgresTenantContext,
): Promise<NotificationSettings> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<SettingsRow>(
      "SELECT * FROM notification_settings WHERE workspace_id = $1",
      [tenant.workspaceId],
    );
    if (result.rows[0]) return toSettings(result.rows[0]);
    return defaultSettings(tenant.workspaceId, await profileTimezone(client, tenant.workspaceId));
  });
}

export async function lockStagingNotificationSettings(
  client: PoolClient,
  workspaceId: string,
): Promise<NotificationSettings | null> {
  const result = await client.query<SettingsRow>(
    "SELECT * FROM notification_settings WHERE workspace_id = $1 FOR UPDATE",
    [workspaceId],
  );
  return result.rows[0] ? toSettings(result.rows[0]) : null;
}

export async function readStagingNotificationSettings(
  client: PoolClient,
  workspaceId: string,
): Promise<NotificationSettings | null> {
  const result = await client.query<SettingsRow>(
    "SELECT * FROM notification_settings WHERE workspace_id = $1",
    [workspaceId],
  );
  return result.rows[0] ? toSettings(result.rows[0]) : null;
}

async function validateTrackIds(
  client: PoolClient,
  workspaceId: string,
  input: unknown,
): Promise<string[]> {
  if (!Array.isArray(input) || input.some((entry) => typeof entry !== "string")) {
    throw new NotificationValidationError("INVALID_TRACKS", "Choose valid opportunity tracks.");
  }
  const unique = [...new Set(input as string[])];
  if (unique.length > 20) {
    throw new NotificationValidationError(
      "INVALID_TRACKS",
      "Choose no more than 20 opportunity tracks.",
    );
  }
  if (unique.length === 0) return unique;
  const selectable = await client.query<{ id: string }>(
    `SELECT t.id FROM tracks t JOIN profiles p ON p.id = t.profile_id
      WHERE p.workspace_id = $1 AND t.id = ANY($2::uuid[])`,
    [workspaceId, unique],
  );
  if (selectable.rows.length !== unique.length) {
    throw new NotificationValidationError(
      "INVALID_TRACKS",
      "One or more selected tracks are not available.",
    );
  }
  return unique;
}

function validateExclusions(input: unknown): string[] {
  if (!Array.isArray(input) || input.some((entry) => typeof entry !== "string")) {
    throw new NotificationValidationError(
      "INVALID_EXCLUSIONS",
      "Enter exclusions as a list of terms.",
    );
  }
  const values = (input as string[])
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 50);
  if (values.some((entry) => entry.length > 120)) {
    throw new NotificationValidationError(
      "INVALID_EXCLUSIONS",
      "Each exclusion must be 120 characters or fewer.",
    );
  }
  return [...new Set(values)];
}

export async function cancelPendingStagingAlerts(
  client: PoolClient,
  workspaceId: string,
  code: string,
  message: string,
  now: Date,
): Promise<number> {
  const canceled = await client.query(
    `UPDATE notification_outbox
        SET status = 'canceled', last_error_code = $2, last_error = $3,
            updated_at = $4
      WHERE workspace_id = $1 AND status IN ('scheduled', 'queued')
        AND purpose IN ('alert', 'digest')`,
    [workspaceId, code, message.slice(0, 300), now.toISOString()],
  );
  await client.query(
    `UPDATE notification_items
        SET status = 'canceled', updated_at = $2
      WHERE workspace_id = $1 AND status IN ('queued', 'queued_digest')`,
    [workspaceId, now.toISOString()],
  );
  return canceled.rowCount ?? 0;
}

export async function saveStagingNotificationPreferences(
  pool: Pool,
  tenant: PostgresTenantContext,
  input: {
    trackIds?: unknown;
    minFit?: unknown;
    exclusions?: unknown;
    cadence?: unknown;
    timezone?: unknown;
    consent?: unknown;
  },
  now = new Date(),
): Promise<NotificationSettings> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    await ensureStagingNotificationSettings(client, tenant.workspaceId);
    const current = await lockStagingNotificationSettings(client, tenant.workspaceId);
    if (!current) throw new Error("Notification settings are unavailable");
    const trackIds =
      input.trackIds === undefined
        ? current.trackIds
        : await validateTrackIds(client, tenant.workspaceId, input.trackIds);
    const exclusions =
      input.exclusions === undefined
        ? current.exclusions
        : validateExclusions(input.exclusions);
    if (input.minFit !== undefined) {
      if (
        typeof input.minFit !== "number" ||
        !Number.isFinite(input.minFit) ||
        input.minFit < 0 ||
        input.minFit > 100
      ) {
        throw new NotificationValidationError(
          "INVALID_MIN_FIT",
          "Enter a fit threshold from 0 to 100.",
        );
      }
    }
    const minFit = input.minFit === undefined ? current.minFit : (input.minFit as number);
    if (
      input.cadence !== undefined &&
      !["immediate", "daily", "weekly"].includes(input.cadence as string)
    ) {
      throw new NotificationValidationError(
        "INVALID_CADENCE",
        "Choose immediate, daily, or weekly alerts.",
      );
    }
    const cadence = (input.cadence === undefined
      ? current.cadence
      : input.cadence) as NotificationCadence;
    if (input.timezone !== undefined && !isValidTimeZone(input.timezone)) {
      throw new NotificationValidationError(
        "INVALID_TIMEZONE",
        "Choose a valid IANA time zone.",
      );
    }
    const timezone =
      input.timezone === undefined ? current.timezone : (input.timezone as string);
    if (input.consent !== undefined && typeof input.consent !== "boolean") {
      throw new NotificationValidationError(
        "INVALID_CONSENT",
        "Choose whether opportunity emails are enabled.",
      );
    }
    const consent =
      input.consent === undefined ? current.consent : (input.consent as boolean);
    if (consent) {
      if (current.addressStatus !== "verified") {
        throw new NotificationValidationError(
          "EMAIL_NOT_VERIFIED",
          "Verify the owner email address before enabling opportunity alerts.",
        );
      }
      if (current.suppressed) {
        throw new NotificationValidationError(
          "EMAIL_SUPPRESSED",
          "This address is suppressed after a delivery problem. Verify a different address to resume alerts.",
        );
      }
    }
    const consentAt = !consent
      ? null
      : current.consentAt && current.consent
        ? current.consentAt
        : now.toISOString();
    const nextDigest =
      cadence === "immediate"
        ? null
        : current.nextDigestAt && cadence === current.cadence && current.consent
          ? current.nextDigestAt
          : nextDigestAt(now, cadence, timezone).toISOString();
    const updated = await client.query<SettingsRow>(
      `UPDATE notification_settings
          SET track_ids_json = $2::jsonb, min_fit = $3, exclusions_json = $4::jsonb,
              cadence = $5, timezone = $6, consent = $7, consent_at = $8,
              next_digest_at = $9, updated_at = $10
        WHERE workspace_id = $1
        RETURNING *`,
      [
        tenant.workspaceId,
        JSON.stringify(trackIds),
        minFit,
        JSON.stringify(exclusions),
        cadence,
        timezone,
        consent,
        consentAt,
        nextDigest,
        now.toISOString(),
      ],
    );
    if (input.consent === false) {
      await cancelPendingStagingAlerts(
        client,
        tenant.workspaceId,
        "CONSENT_REVOKED",
        "Pending alerts were canceled after opportunity emails were turned off.",
        now,
      );
    }
    return toSettings(updated.rows[0]);
  });
}

export function hashNotificationToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

async function revokeTokensForAddress(
  client: PoolClient,
  workspaceId: string,
  addressHash: string,
  purposes: StagingTokenPurpose[],
  now: Date,
): Promise<void> {
  if (purposes.length === 0) return;
  await client.query(
    `UPDATE notification_tokens SET revoked_at = $4
      WHERE workspace_id = $1 AND address_hash = $2
        AND revoked_at IS NULL AND purpose = ANY($3::text[])`,
    [workspaceId, addressHash, purposes, now.toISOString()],
  );
}

export async function issueStagingToken(
  client: PoolClient,
  input: {
    workspaceId: string;
    addressHash: string;
    purpose: StagingTokenPurpose;
    ttlMs?: number;
    now: Date;
  },
): Promise<{ token: string; tokenId: string; expiresAt: string }> {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenId = crypto.randomUUID();
  const ttlMs =
    input.ttlMs ??
    (input.purpose === "verification"
      ? 60 * 60 * 1000
      : 30 * 24 * 60 * 60 * 1000);
  const expiresAt = new Date(input.now.getTime() + ttlMs).toISOString();
  await client.query(
    `INSERT INTO notification_tokens
       (id, workspace_id, address_hash, purpose, token_hash, expires_at,
        used_at, revoked_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, NULL, NULL, $7)`,
    [
      tokenId,
      input.workspaceId,
      input.addressHash,
      input.purpose,
      hashNotificationToken(token),
      expiresAt,
      input.now.toISOString(),
    ],
  );
  return { token, tokenId, expiresAt };
}

async function countRecentTokens(
  client: PoolClient,
  workspaceId: string,
  addressHash: string,
  purpose: StagingTokenPurpose,
  windowMs: number,
  now: Date,
): Promise<number> {
  const since = new Date(now.getTime() - windowMs).toISOString();
  const result = await client.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM notification_tokens
      WHERE workspace_id = $1 AND address_hash = $2 AND purpose = $3
        AND created_at >= $4`,
    [workspaceId, addressHash, purpose, since],
  );
  return Number(result.rows[0]?.count ?? 0) || 0;
}

export async function enqueueNotificationDispatchJob(
  client: PoolClient,
  input: {
    workspaceId: string;
    ownerUserId: string;
    outboxId: string;
    availableAt?: Date | null;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO jobs
       (id, workspace_id, owner_user_id, kind, payload_json, dedupe_key,
        state, available_at, attempts, max_attempts, created_at, updated_at,
        legacy_record_json)
     VALUES ($1, $2, $3, 'notification.dispatch', $4::jsonb, $5, 'queued',
             COALESCE($6::timestamptz, now()), 0, 5, now(), now(), '{}'::jsonb)
     ON CONFLICT (workspace_id, dedupe_key) DO NOTHING`,
    [
      crypto.randomUUID(),
      input.workspaceId,
      input.ownerUserId,
      JSON.stringify({ outboxId: input.outboxId }),
      `notification.dispatch:${input.outboxId}`,
      input.availableAt?.toISOString() ?? null,
    ],
  );
}

async function insertOutbox(
  client: PoolClient,
  input: {
    workspaceId: string;
    purpose: OutboxPurpose;
    recipientRef: string;
    recipientHash: string | null;
    idempotencyKey: string;
    payload?: FrozenPayload;
    status: "scheduled" | "queued";
    nextAttemptAt?: Date | null;
    now: Date;
  },
): Promise<string> {
  const id = crypto.randomUUID();
  const payloadJson = input.payload ? JSON.stringify(input.payload) : "";
  const payloadEncrypted = input.payload ? encryptSensitive(payloadJson) : "";
  const payloadHash = input.payload
    ? crypto.createHash("sha256").update(payloadJson).digest("hex")
    : "";
  const windowExpiresAt =
    input.payload && input.status === "queued"
      ? new Date(input.now.getTime() + RETRY_WINDOW_MS).toISOString()
      : null;
  await client.query(
    `INSERT INTO notification_outbox
       (id, workspace_id, purpose, recipient_ref, recipient_hash,
        payload_encrypted, payload_hash, idempotency_key, status,
        attempt_count, next_attempt_at, window_expires_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, $10, $11, $12, $12)`,
    [
      id,
      input.workspaceId,
      input.purpose,
      input.recipientRef,
      input.recipientHash,
      payloadEncrypted,
      payloadHash,
      input.idempotencyKey,
      input.status,
      input.nextAttemptAt?.toISOString() ?? null,
      windowExpiresAt,
      input.now.toISOString(),
    ],
  );
  return id;
}

export async function requestStagingVerificationEmail(
  pool: Pool,
  tenant: PostgresTenantContext,
  addressInput: unknown,
  now = new Date(),
): Promise<{
  settings: NotificationSettings;
  addressChanged: boolean;
  outboxId: string;
}> {
  const address = normalizeEmailAddress(addressInput);
  if (!address) {
    throw new NotificationValidationError(
      "INVALID_EMAIL",
      "Enter a valid email address for the workspace owner.",
    );
  }
  const addressHash = addressLookupHash(address);
  return withPostgresTransaction(pool, tenant, async (client) => {
    await ensureStagingNotificationSettings(client, tenant.workspaceId);
    const current = await lockStagingNotificationSettings(client, tenant.workspaceId);
    if (!current) throw new Error("Notification settings are unavailable");
    const addressChanged = current.addressHash !== addressHash;
    if (addressChanged) {
      if (current.addressHash) {
        await revokeTokensForAddress(
          client,
          tenant.workspaceId,
          current.addressHash,
          ["verification", "unsubscribe"],
          now,
        );
      }
      await client.query(
        `UPDATE notification_settings
            SET address_encrypted = $2, address_hash = $3,
                address_status = 'pending', verified_at = NULL,
                consent = false, consent_at = NULL, suppressed = false,
                suppression_reason = NULL, next_digest_at = NULL, updated_at = $4
          WHERE workspace_id = $1`,
        [tenant.workspaceId, encryptSensitive(address), addressHash, now.toISOString()],
      );
      await cancelPendingStagingAlerts(
        client,
        tenant.workspaceId,
        "ADDRESS_CHANGED",
        "Pending alerts were canceled because the owner address changed.",
        now,
      );
    } else if (current.addressStatus !== "verified") {
      await client.query(
        `UPDATE notification_settings
            SET address_encrypted = $2, address_status = 'pending',
                verified_at = NULL, next_digest_at = NULL, updated_at = $3
          WHERE workspace_id = $1`,
        [tenant.workspaceId, encryptSensitive(address), now.toISOString()],
      );
    }
    if (
      (await countRecentTokens(
        client,
        tenant.workspaceId,
        addressHash,
        "verification",
        VERIFICATION_WINDOW_MS,
        now,
      )) >= VERIFICATION_REQUEST_LIMIT
    ) {
      throw new NotificationValidationError(
        "RATE_LIMITED",
        "Too many verification requests. Wait before requesting another email.",
      );
    }
    const issued = await issueStagingToken(client, {
      workspaceId: tenant.workspaceId,
      addressHash,
      purpose: "verification",
      now,
    });
    const outboxId = await insertOutbox(client, {
      workspaceId: tenant.workspaceId,
      purpose: "verification",
      recipientRef: tenant.workspaceId,
      recipientHash: addressHash,
      idempotencyKey: `verification:${addressHash}:${crypto.randomUUID()}`,
      payload: {
        version: 1,
        kind: "verification",
        addressHash,
        token: issued.token,
      },
      status: "queued",
      now,
    });
    await enqueueNotificationDispatchJob(client, {
      workspaceId: tenant.workspaceId,
      ownerUserId: tenant.userId,
      outboxId,
    });
    const settings = await readStagingNotificationSettings(client, tenant.workspaceId);
    return {
      settings: settings ?? current,
      addressChanged,
      outboxId,
    };
  });
}

export async function confirmStagingVerificationToken(
  pool: Pool,
  token: string,
  now = new Date(),
): Promise<{ workspaceId: string; addressHash: string; tokenId: string } | null> {
  if (!token || token.length > 200) return null;
  return withPostgresContext(
    pool,
    { notificationTokenHash: hashNotificationToken(token) },
    async (client) => {
      const found = await client.query<{
        id: string;
        workspace_id: string;
        address_hash: string;
      }>(
        `SELECT id, workspace_id, address_hash FROM notification_tokens
          WHERE token_hash = $1 AND purpose = 'verification'
            AND used_at IS NULL AND revoked_at IS NULL AND expires_at > $2
          FOR UPDATE`,
        [hashNotificationToken(token), now.toISOString()],
      );
      const row = found.rows[0];
      if (!row) return null;
      const consumed = await client.query(
        `UPDATE notification_tokens SET used_at = $2
          WHERE id = $1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at > $2`,
        [row.id, now.toISOString()],
      );
      if (consumed.rowCount !== 1) return null;
      const verified = await client.query(
        `UPDATE notification_settings
            SET address_status = 'verified', verified_at = $3,
                suppressed = false, suppression_reason = NULL, updated_at = $3
          WHERE workspace_id = $1 AND address_hash = $2`,
        [row.workspace_id, row.address_hash, now.toISOString()],
      );
      if (verified.rowCount !== 1) {
        throw new NotificationValidationError(
          "TOKEN_INVALID",
          "This verification link is no longer valid for the current address.",
        );
      }
      return {
        workspaceId: row.workspace_id,
        addressHash: row.address_hash,
        tokenId: row.id,
      };
    },
  );
}

export async function queueStagingTestEmail(
  pool: Pool,
  tenant: PostgresTenantContext,
  now = new Date(),
): Promise<{ outboxId: string }> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    await ensureStagingNotificationSettings(client, tenant.workspaceId);
    const settings = await lockStagingNotificationSettings(client, tenant.workspaceId);
    if (!settings || settings.addressStatus !== "verified" || !settings.addressHash) {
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
    const count = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM notification_outbox
        WHERE workspace_id = $1 AND purpose = 'test' AND created_at >= $2`,
      [tenant.workspaceId, since],
    );
    if (Number(count.rows[0]?.count ?? 0) >= TEST_EMAIL_LIMIT) {
      throw new NotificationValidationError(
        "QUOTA_EXHAUSTED",
        "The test email quota is exhausted. Try again later.",
      );
    }
    const outboxId = await insertOutbox(client, {
      workspaceId: tenant.workspaceId,
      purpose: "test",
      recipientRef: tenant.workspaceId,
      recipientHash: settings.addressHash,
      idempotencyKey: `test:${tenant.workspaceId}:${now.toISOString()}:${crypto.randomUUID()}`,
      payload: {
        version: 1,
        kind: "test",
        addressHash: settings.addressHash,
      },
      status: "queued",
      now,
    });
    await enqueueNotificationDispatchJob(client, {
      workspaceId: tenant.workspaceId,
      ownerUserId: tenant.userId,
      outboxId,
    });
    return { outboxId };
  });
}

export type StagingEligibilityResult = {
  eligible: boolean;
  reason?: string;
  item?: NotificationItemPayload & { id: string };
  settings?: NotificationSettings;
};

export async function evaluateStagingNotificationEligibility(
  client: PoolClient,
  workspaceId: string,
  opportunityId: string,
): Promise<StagingEligibilityResult> {
  const settings = await readStagingNotificationSettings(client, workspaceId);
  if (!settings) return { eligible: false, reason: "no_settings" };
  if (!settings.addressHash || settings.addressStatus !== "verified") {
    return { eligible: false, reason: "email_unverified" };
  }
  if (!settings.consent) return { eligible: false, reason: "no_consent" };
  if (settings.suppressed) return { eligible: false, reason: "suppressed" };
  if (settings.trackIds.length === 0) return { eligible: false, reason: "no_selected_track" };

  const opportunityResult = await client.query<{
    id: string;
    title: string;
    description: string | null;
    canonical_url: string | null;
    provider: string | null;
    availability: string;
    stage: string;
  }>(
    `SELECT id, title, description, canonical_url, provider, availability, stage
       FROM opportunities WHERE id = $1 AND workspace_id = $2`,
    [opportunityId, workspaceId],
  );
  const opportunity = opportunityResult.rows[0];
  if (!opportunity) return { eligible: false, reason: "opportunity_unavailable" };
  if (
    opportunity.availability === "closed" ||
    opportunity.stage === "archived" ||
    opportunity.stage === "dismissed"
  ) {
    return { eligible: false, reason: "opportunity_unavailable" };
  }
  const searchable = `${opportunity.title}\n${opportunity.description ?? ""}`.toLowerCase();
  if (
    settings.exclusions.some(
      (term) => term.trim() && searchable.includes(term.trim().toLowerCase()),
    )
  ) {
    return { eligible: false, reason: "excluded" };
  }

  const scores = await client.query<{
    track_id: string;
    score: number | string | null;
    assessment_json: unknown;
    active: boolean;
    type: string;
  }>(
    `SELECT ot.track_id, ot.score, ot.assessment_json, t.active, t.type
       FROM opportunity_tracks ot
       JOIN tracks t ON t.id = ot.track_id
       JOIN profiles p ON p.id = t.profile_id
      WHERE ot.opportunity_id = $1 AND ot.workspace_id = $2
        AND p.workspace_id = $2 AND ot.track_id = ANY($3::uuid[])`,
    [opportunityId, workspaceId, settings.trackIds],
  );
  const active = scores.rows.filter((row) => row.active === true);
  if (active.length === 0) return { eligible: false, reason: "no_active_track" };
  const matching = active.filter((row) => Number(row.score ?? 0) >= settings.minFit);
  if (matching.length === 0) return { eligible: false, reason: "below_fit_threshold" };

  const matchReasons = new Set<string>();
  const uncertainties = new Set<string>();
  for (const match of matching.slice(0, 5)) {
    const assessment =
      match.assessment_json &&
      typeof match.assessment_json === "object" &&
      !Array.isArray(match.assessment_json)
        ? (match.assessment_json as Record<string, unknown>)
        : {};
    if (typeof assessment.explanation === "string" && assessment.explanation.trim()) {
      matchReasons.add(assessment.explanation.trim().slice(0, 240));
    }
    if (Array.isArray(assessment.unknowns)) {
      for (const unknown of assessment.unknowns) {
        if (typeof unknown === "string" && unknown.trim()) {
          uncertainties.add(unknown.trim().slice(0, 120));
        }
      }
    }
    matchReasons.add(
      `Fit score ${Math.round(Number(match.score ?? 0))}/100 against your selected criteria.`,
    );
  }
  return {
    eligible: true,
    settings,
    item: {
      id: "",
      opportunityId,
      title: opportunity.title,
      trackIds: matching.map((row) => row.track_id),
      trackTypes: [...new Set(matching.map((row) => row.type))],
      matchReasons: [...matchReasons].slice(0, 6),
      source: {
        provider: opportunity.provider ?? "unknown",
        url: opportunity.canonical_url ?? "",
        availability: opportunity.availability,
        uncertainty:
          uncertainties.size > 0
            ? [...uncertainties].slice(0, 3).join("; ")
            : "Some opportunity details remain unverified.",
      },
      score: Math.max(...matching.map((row) => Number(row.score ?? 0))),
    },
  };
}

export async function queueEligibleStagingAlert(
  pool: Pool,
  tenant: PostgresTenantContext,
  input: { opportunityId: string; now?: Date },
): Promise<{ queued: boolean; reason: string; itemId?: string; outboxId?: string }> {
  const now = input.now ?? new Date();
  return withPostgresTransaction(pool, tenant, async (client) => {
    await ensureStagingNotificationSettings(client, tenant.workspaceId);
    const eligibility = await evaluateStagingNotificationEligibility(
      client,
      tenant.workspaceId,
      input.opportunityId,
    );
    if (!eligibility.eligible || !eligibility.item || !eligibility.settings) {
      return { queued: false, reason: eligibility.reason ?? "ineligible" };
    }
    const settings = eligibility.settings;
    const itemId = crypto.randomUUID();
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO notification_items
         (id, workspace_id, opportunity_id, generation_key, track_ids_json,
          title, match_reasons_json, source_json, score, status, created_at, updated_at)
       VALUES ($1, $2, $3, 'opportunity', $4::jsonb, $5, $6::jsonb, $7::jsonb,
               $8, $9, $10, $10)
       ON CONFLICT (workspace_id, opportunity_id, generation_key) DO NOTHING
       RETURNING id`,
      [
        itemId,
        tenant.workspaceId,
        input.opportunityId,
        JSON.stringify(eligibility.item.trackIds),
        eligibility.item.title,
        JSON.stringify(eligibility.item.matchReasons),
        JSON.stringify(eligibility.item.source),
        eligibility.item.score,
        settings.cadence === "immediate" ? "queued" : "queued_digest",
        now.toISOString(),
      ],
    );
    if (!inserted.rows[0]) {
      const existing = await client.query<{ id: string; track_ids_json: unknown }>(
        `SELECT id, track_ids_json FROM notification_items
          WHERE workspace_id = $1 AND opportunity_id = $2 AND generation_key = 'opportunity'`,
        [tenant.workspaceId, input.opportunityId],
      );
      const existingRow = existing.rows[0];
      if (existingRow) {
        const combined = [
          ...new Set([
            ...stringArray(existingRow.track_ids_json),
            ...eligibility.item.trackIds,
          ]),
        ];
        await client.query(
          `UPDATE notification_items SET track_ids_json = $2::jsonb, updated_at = $3
            WHERE id = $1`,
          [existingRow.id, JSON.stringify(combined), now.toISOString()],
        );
        return { queued: false, reason: "duplicate", itemId: existingRow.id };
      }
      return { queued: false, reason: "duplicate" };
    }

    if (settings.cadence === "immediate") {
      const unsubscribe = await issueStagingToken(client, {
        workspaceId: tenant.workspaceId,
        addressHash: settings.addressHash ?? "",
        purpose: "unsubscribe",
        now,
      });
      const outboxId = await insertOutbox(client, {
        workspaceId: tenant.workspaceId,
        purpose: "alert",
        recipientRef: tenant.workspaceId,
        recipientHash: settings.addressHash,
        idempotencyKey: `alert:${itemId}`,
        payload: {
          version: 1,
          kind: "alert",
          addressHash: settings.addressHash ?? "",
          item: { ...eligibility.item, itemId },
          unsubscribeToken: unsubscribe.token,
        },
        status: "queued",
        now,
      });
      await client.query(
        "INSERT INTO notification_outbox_items (workspace_id, outbox_id, item_id) VALUES ($1, $2, $3)",
        [tenant.workspaceId, outboxId, itemId],
      );
      await enqueueNotificationDispatchJob(client, {
        workspaceId: tenant.workspaceId,
        ownerUserId: tenant.userId,
        outboxId,
      });
      return { queued: true, reason: "queued", itemId, outboxId };
    }

    const storedNext = settings.nextDigestAt ? new Date(settings.nextDigestAt) : null;
    const due =
      storedNext && storedNext.getTime() > now.getTime()
        ? storedNext
        : nextDigestAt(now, settings.cadence, settings.timezone);
    const dueIso = due.toISOString();
    const idempotencyKey = `digest:${tenant.workspaceId}:${dueIso}`;
    const existing = await client.query<{ id: string }>(
      `SELECT id FROM notification_outbox
        WHERE workspace_id = $1 AND idempotency_key = $2`,
      [tenant.workspaceId, idempotencyKey],
    );
    let outboxId = existing.rows[0]?.id;
    if (!outboxId) {
      outboxId = await insertOutbox(client, {
        workspaceId: tenant.workspaceId,
        purpose: "digest",
        recipientRef: tenant.workspaceId,
        recipientHash: settings.addressHash,
        idempotencyKey,
        status: "scheduled",
        nextAttemptAt: due,
        now,
      });
      await enqueueNotificationDispatchJob(client, {
        workspaceId: tenant.workspaceId,
        ownerUserId: tenant.userId,
        outboxId,
        availableAt: due,
      });
    }
    await client.query(
      `INSERT INTO notification_outbox_items (workspace_id, outbox_id, item_id)
       VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [tenant.workspaceId, outboxId, itemId],
    );
    await client.query(
      `UPDATE notification_settings SET next_digest_at = $2, updated_at = $3
        WHERE workspace_id = $1`,
      [tenant.workspaceId, dueIso, now.toISOString()],
    );
    return { queued: false, reason: "scheduled_digest", itemId, outboxId };
  });
}

export async function suppressStagingNotificationAddress(
  pool: Pool,
  tenant: PostgresTenantContext,
  addressHash: string,
  reason: string,
  now = new Date(),
): Promise<boolean> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query(
      `UPDATE notification_settings
          SET suppressed = true, suppression_reason = $3,
              next_digest_at = NULL, updated_at = $4
        WHERE workspace_id = $1 AND address_hash = $2`,
      [tenant.workspaceId, addressHash, reason.slice(0, 300), now.toISOString()],
    );
    return result.rowCount === 1;
  });
}

export type StagingTokenRecord = {
  tokenId: string;
  workspaceId: string;
  addressHash: string;
  purpose: StagingTokenPurpose;
  expiresAt: string;
};

function toTokenRecord(row: {
  id: string;
  workspace_id: string;
  address_hash: string;
  purpose: StagingTokenPurpose;
  expires_at: Date;
}): StagingTokenRecord {
  return {
    tokenId: row.id,
    workspaceId: row.workspace_id,
    addressHash: row.address_hash,
    purpose: row.purpose,
    expiresAt: row.expires_at.toISOString(),
  };
}

export async function previewStagingUnsubscribeToken(
  pool: Pool,
  token: string,
  now = new Date(),
): Promise<{ valid: boolean; consent: boolean }> {
  if (!token || token.length > 200) return { valid: false, consent: false };
  return withPostgresContext(
    pool,
    { notificationTokenHash: hashNotificationToken(token) },
    async (client) => {
      const found = await client.query<{
        id: string;
        workspace_id: string;
        address_hash: string;
        purpose: StagingTokenPurpose;
        expires_at: Date;
      }>(
        `SELECT id, workspace_id, address_hash, purpose, expires_at
           FROM notification_tokens
          WHERE token_hash = $1 AND purpose = 'unsubscribe'
            AND revoked_at IS NULL AND expires_at > $2`,
        [hashNotificationToken(token), now.toISOString()],
      );
      const row = found.rows[0];
      if (!row) return { valid: false, consent: false };
      const settings = await readStagingNotificationSettings(client, row.workspace_id);
      if (!settings || settings.addressHash !== row.address_hash) {
        return { valid: false, consent: false };
      }
      return { valid: true, consent: settings.consent };
    },
  );
}

export async function unsubscribeStagingWithToken(
  pool: Pool,
  token: string,
  now = new Date(),
): Promise<{ workspaceId: string; canceled: number; settings: NotificationSettings | null }> {
  if (!token || token.length > 200) {
    throw new NotificationValidationError(
      "TOKEN_INVALID",
      "This unsubscribe link is invalid or has expired.",
    );
  }
  return withPostgresContext(
    pool,
    { notificationTokenHash: hashNotificationToken(token) },
    async (client) => {
      const found = await client.query<{
        id: string;
        workspace_id: string;
        address_hash: string;
      }>(
        `SELECT id, workspace_id, address_hash FROM notification_tokens
          WHERE token_hash = $1 AND purpose = 'unsubscribe'
            AND revoked_at IS NULL AND expires_at > $2`,
        [hashNotificationToken(token), now.toISOString()],
      );
      const row = found.rows[0];
      if (!row) {
        throw new NotificationValidationError(
          "TOKEN_INVALID",
          "This unsubscribe link is invalid or has expired.",
        );
      }
      const updated = await client.query(
        `UPDATE notification_settings
            SET consent = false, consent_at = NULL, next_digest_at = NULL,
                updated_at = $3
          WHERE workspace_id = $1 AND address_hash = $2`,
        [row.workspace_id, row.address_hash, now.toISOString()],
      );
      if (updated.rowCount !== 1) {
        throw new NotificationValidationError(
          "TOKEN_INVALID",
          "This unsubscribe link is invalid or has expired.",
        );
      }
      const canceled = await cancelPendingStagingAlerts(
        client,
        row.workspace_id,
        "UNSUBSCRIBED",
        "Pending opportunity emails were canceled at the owner's request.",
        now,
      );
      return {
        workspaceId: row.workspace_id,
        canceled,
        settings: await readStagingNotificationSettings(client, row.workspace_id),
      };
    },
  );
}

export async function listStagingNotificationDeliveries(
  pool: Pool,
  tenant: PostgresTenantContext,
  limit = 20,
): Promise<StagingOutboxDetail[]> {
  const bounded = Math.max(1, Math.min(100, Math.trunc(limit)));
  return withPostgresTransaction(pool, tenant, async (client) => {
    const rows = await client.query<OutboxRow>(
      `SELECT * FROM notification_outbox
        WHERE workspace_id = $1
        ORDER BY created_at DESC, id DESC
        LIMIT $2`,
      [tenant.workspaceId, bounded],
    );
    return rows.rows.map(toOutboxDetail);
  });
}

export type StagingNotificationItem = {
  id: string;
  opportunityId: string;
  title: string;
  matchReasons: string[];
  status: string;
  createdAt: string;
};

export async function listStagingNotificationItems(
  pool: Pool,
  tenant: PostgresTenantContext,
  limit = 20,
): Promise<StagingNotificationItem[]> {
  const bounded = Math.max(1, Math.min(100, Math.trunc(limit)));
  return withPostgresTransaction(pool, tenant, async (client) => {
    const rows = await client.query<{
      id: string;
      opportunity_id: string;
      title: string;
      match_reasons_json: unknown;
      status: string;
      created_at: Date;
    }>(
      `SELECT id, opportunity_id, title, match_reasons_json, status, created_at
         FROM notification_items
        WHERE workspace_id = $1
        ORDER BY created_at DESC, id DESC
        LIMIT $2`,
      [tenant.workspaceId, bounded],
    );
    return rows.rows.map((row) => ({
      id: row.id,
      opportunityId: row.opportunity_id,
      title: row.title,
      matchReasons: Array.isArray(row.match_reasons_json)
        ? row.match_reasons_json.filter(
            (reason): reason is string => typeof reason === "string",
          )
        : [],
      status: row.status,
      createdAt: row.created_at.toISOString(),
    }));
  });
}

export async function getStagingOutboxRow(
  client: PoolClient,
  workspaceId: string,
  outboxId: string,
): Promise<
  (StagingOutboxDetail & {
    recipientRef: string;
    payloadEncrypted: string;
    payloadHash: string;
    idempotencyKey: string;
  }) | null
> {
  const result = await client.query<OutboxRow>(
    `SELECT * FROM notification_outbox
      WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, outboxId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    ...toOutboxDetail(row),
    recipientRef: row.recipient_ref,
    payloadEncrypted: row.payload_encrypted,
    payloadHash: row.payload_hash,
    idempotencyKey: row.idempotency_key,
  };
}
