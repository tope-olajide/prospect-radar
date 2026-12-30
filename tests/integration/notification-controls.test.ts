import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { openDatabase, closeDatabase } from "@/db/client";
import { ProviderError } from "@/integrations/provider-types";
import type { ResendAdapter } from "@/integrations/resend";
import { NotificationValidationError, saveNotificationPreferences } from "@/modules/notifications/settings";
import {
  previewUnsubscribeToken,
  sendControlledTestEmail,
  unsubscribeWithToken,
} from "@/modules/notifications/service";
import { issueOpaqueToken } from "@/modules/notifications/tokens";
import { getOutbox, listOutbox, queueEligibleAlert } from "@/modules/notifications/outbox";
import {
  dispatchConfig,
  seedNotificationWorkspace,
  seedOpportunity,
  NOTIFICATION_NOW,
} from "../helpers/notifications";

describe("notification controls", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-controls-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
  });
  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("requires a verified stored owner address", async () => {
    seedNotificationWorkspace(sqlite, { verified: false, consent: false });
    await expect(
      sendControlledTestEmail(sqlite, "w1", NOTIFICATION_NOW, {
        adapter: { async send() { return { id: "unused" }; } },
        config: dispatchConfig(),
      }),
    ).rejects.toMatchObject({ code: "EMAIL_NOT_VERIFIED" });
  });

  it("always uses the stored verified owner address", async () => {
    seedNotificationWorkspace(sqlite, { email: "stored-owner@example.com", consent: false });
    const destinations: string[] = [];
    const adapter: ResendAdapter = {
      async send(email) {
        destinations.push(email.to);
        return { id: "re_test_1" };
      },
    };
    const result = await sendControlledTestEmail(sqlite, "w1", NOTIFICATION_NOW, {
      adapter,
      config: dispatchConfig(),
    });
    expect(result.status).toBe("accepted");
    expect(destinations).toEqual(["stored-owner@example.com"]);
    const outbox = sqlite
      .prepare("SELECT purpose, status FROM notification_outbox WHERE workspace_id = 'w1'")
      .get() as { purpose: string; status: string };
    expect(outbox).toEqual({ purpose: "test", status: "accepted" });
  });

  it("enforces the server-side test quota", async () => {
    seedNotificationWorkspace(sqlite);
    const adapter: ResendAdapter = { async send() { return { id: "re_test_quota" }; } };
    for (let index = 0; index < 3; index += 1) {
      const result = await sendControlledTestEmail(sqlite, "w1", NOTIFICATION_NOW, {
        adapter,
        config: dispatchConfig(),
      });
      expect(result.status).toBe("accepted");
    }
    await expect(
      sendControlledTestEmail(sqlite, "w1", NOTIFICATION_NOW, {
        adapter,
        config: dispatchConfig(),
      }),
    ).rejects.toBeInstanceOf(NotificationValidationError);
  });

  it("validates tracks, fit, cadence and time zone before saving preferences", () => {
    seedNotificationWorkspace(sqlite, { verified: true, consent: false });
    expect(() => saveNotificationPreferences(sqlite, "w1", { trackIds: ["not-my-track"] })).toThrow(
      NotificationValidationError,
    );
    expect(() => saveNotificationPreferences(sqlite, "w1", { minFit: 101 })).toThrow(NotificationValidationError);
    expect(() => saveNotificationPreferences(sqlite, "w1", { cadence: "hourly" })).toThrow(NotificationValidationError);
    expect(() => saveNotificationPreferences(sqlite, "w1", { timezone: "Mars/Olympus" })).toThrow(
      NotificationValidationError,
    );
    const saved = saveNotificationPreferences(sqlite, "w1", {
      trackIds: ["t-w1-career"],
      minFit: 72,
      cadence: "daily",
      timezone: "Africa/Lagos",
      consent: true,
    });
    expect(saved.consent).toBe(true);
    expect(saved.consentAt).toBeTruthy();
    expect(saved.timezone).toBe("Africa/Lagos");
  });

  it("previews unsubscribe without state changes and cancels pending alerts only on confirmation", () => {
    const seeded = seedNotificationWorkspace(sqlite);
    seedOpportunity(sqlite, { workspaceId: seeded.workspaceId, trackIds: seeded.trackIds });
    const queued = queueEligibleAlert(sqlite, { workspaceId: "w1", opportunityId: "opp-1", now: NOTIFICATION_NOW });
    if (!queued.outboxId) throw new Error("No alert outbox");
    const issued = issueOpaqueToken(sqlite, {
      workspaceId: "w1",
      addressHash: seeded.addressHash,
      purpose: "unsubscribe",
      now: NOTIFICATION_NOW,
    });
    expect(issued.token).not.toContain(seeded.email);
    expect(previewUnsubscribeToken(sqlite, issued.token, NOTIFICATION_NOW)).toEqual({ valid: true, consent: true });
    expect(getOutbox(sqlite, queued.outboxId)!.status).toBe("queued");

    const result = unsubscribeWithToken(sqlite, issued.token, NOTIFICATION_NOW);
    expect(result.settings.consent).toBe(false);
    expect(result.canceled).toBe(1);
    expect(listOutbox(sqlite)[0].status).toBe("canceled");
  });

  it("reports provider failure truthfully", async () => {
    seedNotificationWorkspace(sqlite);
    const adapter: ResendAdapter = {
      async send() {
        throw new ProviderError("AUTHENTICATION_FAILED", "Rejected.");
      },
    };
    const result = await sendControlledTestEmail(sqlite, "w1", NOTIFICATION_NOW, {
      adapter,
      config: dispatchConfig(),
    });
    expect(result.status).toBe("failed");
    const outbox = sqlite
      .prepare("SELECT status FROM notification_outbox WHERE workspace_id = 'w1'")
      .get() as { status: string };
    expect(outbox.status).toBe("failed");
  });
});
