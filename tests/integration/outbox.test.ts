import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { openDatabase, closeDatabase } from "@/db/client";
import { queueEligibleAlert, freezeDigestOutbox, listOutbox } from "@/modules/notifications/outbox";
import { nextDigestAt } from "@/modules/notifications/schedule";
import { seedNotificationWorkspace, seedOpportunity, NOTIFICATION_NOW } from "../helpers/notifications";

describe("notification outbox", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-outbox-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
  });
  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("queues one alert for an eligible qualified opportunity", () => {
    const seeded = seedNotificationWorkspace(sqlite);
    seedOpportunity(sqlite, { workspaceId: seeded.workspaceId, trackIds: seeded.trackIds });
    const first = queueEligibleAlert(sqlite, { workspaceId: "w1", opportunityId: "opp-1", now: NOTIFICATION_NOW });
    expect(first.queued).toBe(true);
    expect(listOutbox(sqlite)).toHaveLength(1);
    expect(listOutbox(sqlite)[0].purpose).toBe("alert");
  });

  it("does not duplicate repeated unchanged scans", () => {
    const seeded = seedNotificationWorkspace(sqlite);
    seedOpportunity(sqlite, { workspaceId: seeded.workspaceId, trackIds: seeded.trackIds });
    queueEligibleAlert(sqlite, { workspaceId: "w1", opportunityId: "opp-1", now: NOTIFICATION_NOW });
    const repeat = queueEligibleAlert(sqlite, { workspaceId: "w1", opportunityId: "opp-1", now: NOTIFICATION_NOW });
    expect(repeat.queued).toBe(false);
    expect(repeat.reason).toBe("duplicate");
    expect(listOutbox(sqlite)).toHaveLength(1);
    const items = sqlite.prepare("SELECT COUNT(*) AS count FROM notification_items").get() as { count: number };
    expect(Number(items.count)).toBe(1);
  });

  it("excludes disabled tracks, low fit and missing consent", () => {
    const seeded = seedNotificationWorkspace(sqlite);
    seedOpportunity(sqlite, { workspaceId: seeded.workspaceId, trackIds: seeded.trackIds });
    sqlite.prepare("UPDATE tracks SET active = '0' WHERE profile_id = ?").run(seeded.profileId);
    expect(queueEligibleAlert(sqlite, { workspaceId: "w1", opportunityId: "opp-1", now: NOTIFICATION_NOW })).toMatchObject({
      queued: false,
    });

    const low = seedNotificationWorkspace(sqlite, { workspaceId: "w-low", minFit: 99 });
    seedOpportunity(sqlite, { workspaceId: "w-low", opportunityId: "opp-low", trackIds: low.trackIds, score: 20 });
    expect(queueEligibleAlert(sqlite, { workspaceId: "w-low", opportunityId: "opp-low", now: NOTIFICATION_NOW }).reason).toBe("below_fit_threshold");

    const noConsent = seedNotificationWorkspace(sqlite, { workspaceId: "w-no", consent: false });
    seedOpportunity(sqlite, { workspaceId: "w-no", opportunityId: "opp-no", trackIds: noConsent.trackIds });
    expect(queueEligibleAlert(sqlite, { workspaceId: "w-no", opportunityId: "opp-no", now: NOTIFICATION_NOW }).reason).toBe("no_consent");
  });

  it("combines multiple matching tracks for one opportunity", () => {
    const seeded = seedNotificationWorkspace(sqlite, { trackTypes: ["career", "client"] });
    seedOpportunity(sqlite, { workspaceId: seeded.workspaceId, trackIds: seeded.trackIds });
    const result = queueEligibleAlert(sqlite, { workspaceId: "w1", opportunityId: "opp-1", now: NOTIFICATION_NOW });
    expect(result.queued).toBe(true);
    const item = sqlite.prepare("SELECT track_ids_json FROM notification_items WHERE id = ?").get(result.itemId) as { track_ids_json: string };
    expect(JSON.parse(item.track_ids_json)).toHaveLength(2);
  });

  it("schedules a digest in the saved time zone and skips an empty digest", () => {
    const seeded = seedNotificationWorkspace(sqlite, {
      cadence: "daily",
      timezone: "America/New_York",
    });
    seedOpportunity(sqlite, { workspaceId: seeded.workspaceId, trackIds: seeded.trackIds });
    const scheduled = queueEligibleAlert(sqlite, {
      workspaceId: "w1",
      opportunityId: "opp-1",
      now: new Date("2026-01-15T15:00:00.000Z"),
    });
    expect(scheduled.reason).toBe("scheduled_digest");
    const outbox = listOutbox(sqlite)[0];
    expect(outbox.status).toBe("scheduled");
    expect(outbox.nextAttemptAt).toBe("2026-01-16T13:00:00.000Z");

    sqlite.prepare("UPDATE notification_items SET status = 'canceled'").run();
    expect(freezeDigestOutbox(sqlite, outbox.id, new Date("2026-01-16T13:00:00.000Z"))).toBe(false);
    expect(listOutbox(sqlite)[0].status).toBe("canceled");
  });

  it("computes digest times across daylight-saving boundaries", () => {
    expect(
      nextDigestAt(new Date("2026-03-07T15:00:00.000Z"), "daily", "America/New_York").toISOString(),
    ).toBe("2026-03-08T12:00:00.000Z");
    expect(
      nextDigestAt(new Date("2026-10-31T14:00:00.000Z"), "daily", "America/New_York").toISOString(),
    ).toBe("2026-11-01T13:00:00.000Z");
  });
});
