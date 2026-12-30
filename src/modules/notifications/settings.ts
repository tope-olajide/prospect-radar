import type Database from "better-sqlite3";
import {
  addressLookupHash,
  decryptSensitive,
  encryptSensitive,
  normalizeEmailAddress,
} from "@/modules/notifications/address";
import { isValidTimeZone, nextDigestAt, type NotificationCadence } from "@/modules/notifications/schedule";
import { revokeTokensForAddress } from "@/modules/notifications/tokens";

export type AddressStatus = "unset" | "pending" | "verified";

export interface NotificationSettings {
  workspaceId: string;
  email: string | null;
  addressHash: string | null;
  addressStatus: AddressStatus;
  verifiedAt: string | null;
  consent: boolean;
  consentAt: string | null;
  trackIds: string[];
  minFit: number;
  exclusions: string[];
  cadence: NotificationCadence;
  timezone: string;
  suppressed: boolean;
  suppressionReason: string | null;
  lastDigestAt: string | null;
  nextDigestAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface SettingsRow {
  workspace_id: string;
  address_encrypted: string | null;
  address_hash: string | null;
  address_status: AddressStatus;
  verified_at: string | null;
  consent: number;
  consent_at: string | null;
  track_ids_json: string;
  min_fit: number;
  exclusions_json: string;
  cadence: NotificationCadence;
  timezone: string;
  suppressed: number;
  suppression_reason: string | null;
  last_digest_at: string | null;
  next_digest_at: string | null;
  created_at: string;
  updated_at: string;
}

export class NotificationValidationError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "NotificationValidationError";
  }
}

function stringArray(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    return [];
  }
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
    verifiedAt: row.verified_at,
    consent: Boolean(row.consent),
    consentAt: row.consent_at,
    trackIds: stringArray(row.track_ids_json),
    minFit: Number(row.min_fit),
    exclusions: stringArray(row.exclusions_json),
    cadence: row.cadence,
    timezone: row.timezone,
    suppressed: Boolean(row.suppressed),
    suppressionReason: row.suppression_reason,
    lastDigestAt: row.last_digest_at,
    nextDigestAt: row.next_digest_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function defaultSettings(sqlite: Database.Database, workspaceId: string): NotificationSettings {
  const now = new Date().toISOString();
  const profile = sqlite
    .prepare("SELECT timezone FROM profiles WHERE workspace_id = ?")
    .get(workspaceId) as { timezone?: string } | undefined;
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
    timezone: profile?.timezone && isValidTimeZone(profile.timezone) ? profile.timezone : "UTC",
    suppressed: false,
    suppressionReason: null,
    lastDigestAt: null,
    nextDigestAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function ensureNotificationSettings(sqlite: Database.Database, workspaceId: string): void {
  const existing = sqlite
    .prepare("SELECT workspace_id FROM notification_settings WHERE workspace_id = ?")
    .get(workspaceId);
  if (existing) return;
  const defaults = defaultSettings(sqlite, workspaceId);
  sqlite
    .prepare(
      `INSERT INTO notification_settings
        (workspace_id, address_status, track_ids_json, min_fit, exclusions_json, cadence, timezone, created_at, updated_at)
       VALUES (?, 'unset', '[]', 60, '[]', 'immediate', ?, ?, ?)
       ON CONFLICT(workspace_id) DO NOTHING`,
    )
    .run(workspaceId, defaults.timezone, defaults.createdAt, defaults.updatedAt);
}

export function getNotificationSettings(sqlite: Database.Database, workspaceId: string): NotificationSettings {
  const existing = sqlite
    .prepare("SELECT * FROM notification_settings WHERE workspace_id = ?")
    .get(workspaceId) as SettingsRow | undefined;
  return existing ? toSettings(existing) : defaultSettings(sqlite, workspaceId);
}

function validateTrackIds(sqlite: Database.Database, workspaceId: string, input: unknown): string[] {
  if (!Array.isArray(input) || input.some((entry) => typeof entry !== "string")) {
    throw new NotificationValidationError("INVALID_TRACKS", "Choose valid opportunity tracks.");
  }
  const unique = [...new Set(input as string[])];
  if (unique.length > 20) {
    throw new NotificationValidationError("INVALID_TRACKS", "Choose no more than 20 opportunity tracks.");
  }
  const selectable = new Set(
    (
      sqlite
        .prepare(
          `SELECT t.id FROM tracks t JOIN profiles p ON p.id = t.profile_id WHERE p.workspace_id = ?`,
        )
        .all(workspaceId) as { id: string }[]
    ).map((row) => row.id),
  );
  if (unique.some((id) => !selectable.has(id))) {
    throw new NotificationValidationError("INVALID_TRACKS", "One or more selected tracks are not available.");
  }
  return unique;
}

function validateExclusions(input: unknown): string[] {
  if (!Array.isArray(input) || input.some((entry) => typeof entry !== "string")) {
    throw new NotificationValidationError("INVALID_EXCLUSIONS", "Enter exclusions as a list of terms.");
  }
  const values = (input as string[])
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 50);
  if (values.some((entry) => entry.length > 120)) {
    throw new NotificationValidationError("INVALID_EXCLUSIONS", "Each exclusion must be 120 characters or fewer.");
  }
  return [...new Set(values)];
}

export function saveNotificationPreferences(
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
  ensureNotificationSettings(sqlite, workspaceId);
  const current = getNotificationSettings(sqlite, workspaceId);
  const trackIds = input.trackIds === undefined ? current.trackIds : validateTrackIds(sqlite, workspaceId, input.trackIds);
  const exclusions = input.exclusions === undefined ? current.exclusions : validateExclusions(input.exclusions);
  if (input.minFit !== undefined) {
    if (typeof input.minFit !== "number" || !Number.isFinite(input.minFit) || input.minFit < 0 || input.minFit > 100) {
      throw new NotificationValidationError("INVALID_MIN_FIT", "Enter a fit threshold from 0 to 100.");
    }
  }
  const minFit = input.minFit === undefined ? current.minFit : (input.minFit as number);
  if (input.cadence !== undefined && !["immediate", "daily", "weekly"].includes(input.cadence as string)) {
    throw new NotificationValidationError("INVALID_CADENCE", "Choose immediate, daily, or weekly alerts.");
  }
  const cadence = (input.cadence === undefined ? current.cadence : input.cadence) as NotificationCadence;
  if (input.timezone !== undefined && !isValidTimeZone(input.timezone)) {
    throw new NotificationValidationError("INVALID_TIMEZONE", "Choose a valid IANA time zone.");
  }
  const timezone = input.timezone === undefined ? current.timezone : (input.timezone as string);
  if (input.consent !== undefined && typeof input.consent !== "boolean") {
    throw new NotificationValidationError("INVALID_CONSENT", "Choose whether opportunity emails are enabled.");
  }
  const consent = input.consent === undefined ? current.consent : (input.consent as boolean);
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
  sqlite
    .prepare(
      `UPDATE notification_settings
       SET track_ids_json = ?, min_fit = ?, exclusions_json = ?, cadence = ?, timezone = ?,
           consent = ?, consent_at = ?, next_digest_at = ?, updated_at = ?
       WHERE workspace_id = ?`,
    )
    .run(
      JSON.stringify(trackIds),
      minFit,
      JSON.stringify(exclusions),
      cadence,
      timezone,
      consent ? 1 : 0,
      consentAt,
      nextDigest,
      now.toISOString(),
      workspaceId,
    );
  return getNotificationSettings(sqlite, workspaceId);
}

export function beginAddressChange(
  sqlite: Database.Database,
  workspaceId: string,
  addressInput: unknown,
  now = new Date(),
): { settings: NotificationSettings; addressChanged: boolean; addressHash: string } {
  const address = normalizeEmailAddress(addressInput);
  if (!address) {
    throw new NotificationValidationError("INVALID_EMAIL", "Enter a valid email address for the workspace owner.");
  }
  ensureNotificationSettings(sqlite, workspaceId);
  const current = getNotificationSettings(sqlite, workspaceId);
  const hash = addressLookupHash(address);
  const addressChanged = current.addressHash !== hash;
  if (addressChanged) {
    if (current.addressHash) {
      revokeTokensForAddress(sqlite, workspaceId, current.addressHash, ["verification", "unsubscribe"], now);
    }
    sqlite
      .prepare(
        `UPDATE notification_settings
         SET address_encrypted = ?, address_hash = ?, address_status = 'pending', verified_at = NULL,
             consent = 0, consent_at = NULL, suppressed = 0, suppression_reason = NULL,
             next_digest_at = NULL, updated_at = ?
         WHERE workspace_id = ?`,
      )
      .run(encryptSensitive(address), hash, now.toISOString(), workspaceId);
  } else if (current.addressStatus !== "verified") {
    sqlite
      .prepare(
        `UPDATE notification_settings
         SET address_encrypted = ?, address_status = 'pending', verified_at = NULL,
             next_digest_at = NULL, updated_at = ?
         WHERE workspace_id = ?`,
      )
      .run(encryptSensitive(address), now.toISOString(), workspaceId);
  }
  return {
    settings: getNotificationSettings(sqlite, workspaceId),
    addressChanged,
    addressHash: hash,
  };
}

export function markAddressVerified(
  sqlite: Database.Database,
  workspaceId: string,
  addressHash: string,
  now = new Date(),
): NotificationSettings | null {
  const result = sqlite
    .prepare(
      `UPDATE notification_settings
       SET address_status = 'verified', verified_at = ?, suppressed = 0, suppression_reason = NULL, updated_at = ?
       WHERE workspace_id = ? AND address_hash = ?`,
    )
    .run(now.toISOString(), now.toISOString(), workspaceId, addressHash);
  return result.changes === 1 ? getNotificationSettings(sqlite, workspaceId) : null;
}

export function suppressNotificationAddress(
  sqlite: Database.Database,
  workspaceId: string,
  addressHash: string,
  reason: string,
  now = new Date(),
): boolean {
  const result = sqlite
    .prepare(
      `UPDATE notification_settings
       SET suppressed = 1, suppression_reason = ?, next_digest_at = NULL, updated_at = ?
       WHERE workspace_id = ? AND address_hash = ?`,
    )
    .run(reason.slice(0, 300), now.toISOString(), workspaceId, addressHash);
  return result.changes === 1;
}
