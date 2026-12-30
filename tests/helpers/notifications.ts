import type Database from "better-sqlite3";
import { addressLookupHash, encryptSensitive } from "@/modules/notifications/address";
import { ensureNotificationSettings } from "@/modules/notifications/settings";
import type { NotificationCadence } from "@/modules/notifications/schedule";

export const NOTIFICATION_NOW = new Date("2026-01-15T12:00:00.000Z");

export function seedNotificationWorkspace(
  sqlite: Database.Database,
  input: {
    workspaceId?: string;
    email?: string;
    verified?: boolean;
    consent?: boolean;
    trackTypes?: Array<"career" | "client" | "project">;
    cadence?: NotificationCadence;
    timezone?: string;
    minFit?: number;
  } = {},
) {
  const workspaceId = input.workspaceId ?? "w1";
  const email = input.email ?? "owner@example.com";
  const now = NOTIFICATION_NOW.toISOString();
  sqlite.prepare("INSERT OR IGNORE INTO workspaces (id, name, created_at) VALUES (?, ?, ?)").run(workspaceId, "Workspace", now);
  sqlite
    .prepare("INSERT OR IGNORE INTO profiles (id, workspace_id, display_name, timezone, updated_at) VALUES (?, ?, ?, ?, ?)")
    .run(`p-${workspaceId}`, workspaceId, "Owner", input.timezone ?? "UTC", now);
  const types = input.trackTypes ?? ["career", "client", "project"];
  const trackIds: string[] = [];
  for (const type of types) {
    const trackId = `t-${workspaceId}-${type}`;
    trackIds.push(trackId);
    sqlite
      .prepare(
        `INSERT OR IGNORE INTO tracks (id, profile_id, type, active, preferences_json, scoring_weights_json, search_strategy_json, updated_at)
         VALUES (?, ?, ?, '1', '{}', '{}', '{}', ?)`,
      )
      .run(trackId, `p-${workspaceId}`, type, now);
  }
  ensureNotificationSettings(sqlite, workspaceId);
  const hash = addressLookupHash(email);
  sqlite
    .prepare(
      `UPDATE notification_settings
       SET address_encrypted = ?, address_hash = ?, address_status = ?,
           verified_at = ?, consent = ?, consent_at = ?, track_ids_json = ?, min_fit = ?,
           exclusions_json = '[]', cadence = ?, timezone = ?, suppressed = 0, suppression_reason = NULL,
           next_digest_at = NULL, updated_at = ?
       WHERE workspace_id = ?`,
    )
    .run(
      encryptSensitive(email),
      hash,
      input.verified === false ? "pending" : "verified",
      input.verified === false ? null : now,
      input.consent === false ? 0 : 1,
      input.consent === false ? null : now,
      JSON.stringify(trackIds),
      input.minFit ?? 60,
      input.cadence ?? "immediate",
      input.timezone ?? "UTC",
      now,
      workspaceId,
    );
  return { workspaceId, email, addressHash: hash, trackIds, profileId: `p-${workspaceId}` };
}

export function seedOpportunity(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    opportunityId?: string;
    title?: string;
    trackIds: string[];
    score?: number | Record<string, number>;
    availability?: string;
    stage?: string;
  },
): { opportunityId: string } {
  const opportunityId = input.opportunityId ?? "opp-1";
  const now = NOTIFICATION_NOW.toISOString();
  sqlite
    .prepare(
      `INSERT OR REPLACE INTO opportunities
        (id, workspace_id, title, url, source, status, created_at, canonical_url, provider, description,
         availability, stage, type, updated_at)
       VALUES (?, ?, ?, ?, 'fixture', 'new', ?, ?, 'fixture-provider', ?, ?, ?, 'career', ?)`,
    )
    .run(
      opportunityId,
      input.workspaceId,
      input.title ?? "Senior platform engineer",
      `https://example.com/opportunities/${opportunityId}`,
      now,
      `https://example.com/opportunities/${opportunityId}`,
      "A fixture opportunity for notification tests.",
      input.availability ?? "open",
      input.stage ?? "new",
      now,
    );
  for (const trackId of input.trackIds) {
    const score =
      typeof input.score === "number" ? input.score : (input.score?.[trackId] ?? 85);
    sqlite
      .prepare(
        `INSERT OR REPLACE INTO opportunity_tracks
          (opportunity_id, track_id, workspace_id, assessment_json, score, priority, updated_at)
         VALUES (?, ?, ?, ?, ?, 'high', ?)`,
      )
      .run(
        opportunityId,
        trackId,
        input.workspaceId,
        JSON.stringify({ explanation: "The role matches the confirmed skills and preferences.", unknowns: ["Compensation is unverified."] }),
        score,
        now,
      );
  }
  return { opportunityId };
}

export function dispatchConfig(overrides: Partial<{
  configured: boolean;
  fromAddress: string | null;
  approvedDomain: string | null;
  idempotencyForwardingVerified: boolean;
  webhookConfigured: boolean;
  reason: string | null;
}> = {}) {
  return {
    configured: true,
    fromAddress: "alerts@example.com",
    approvedDomain: "example.com",
    idempotencyForwardingVerified: true,
    webhookConfigured: true,
    reason: null,
    ...overrides,
  };
}
