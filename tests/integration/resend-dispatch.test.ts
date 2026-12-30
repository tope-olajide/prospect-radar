import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { openDatabase, closeDatabase } from "@/db/client";
import { ProviderError } from "@/integrations/provider-types";
import type { ResendAdapter } from "@/integrations/resend";
import { queueEligibleAlert, getOutbox } from "@/modules/notifications/outbox";
import { dispatchOutbox } from "@/modules/resend/dispatch";
import { seedNotificationWorkspace, seedOpportunity, dispatchConfig, NOTIFICATION_NOW } from "../helpers/notifications";

describe("resend dispatch", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-dispatch-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
  });
  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function queuedAlert(): string {
    const seeded = seedNotificationWorkspace(sqlite);
    seedOpportunity(sqlite, { workspaceId: seeded.workspaceId, trackIds: seeded.trackIds });
    const queued = queueEligibleAlert(sqlite, { workspaceId: "w1", opportunityId: "opp-1", now: NOTIFICATION_NOW });
    if (!queued.outboxId) throw new Error("No alert outbox was created");
    return queued.outboxId;
  }

  it("records provider acceptance separately from delivery", async () => {
    const outboxId = queuedAlert();
    const sent: Array<{ to: string; idempotencyKey: string; text: string; html: string }> = [];
    const adapter: ResendAdapter = {
      async send(email) {
        sent.push({ to: email.to, idempotencyKey: email.idempotencyKey, text: email.text, html: email.html });
        return { id: "re_123" };
      },
    };
    const result = await dispatchOutbox(sqlite, outboxId, {
      now: () => NOTIFICATION_NOW,
      adapter,
      config: dispatchConfig(),
      appOrigin: "https://app.example.com",
    });
    expect(result.status).toBe("accepted");
    expect(sent[0].to).toBe("owner@example.com");
    expect(sent[0].idempotencyKey).toBeTruthy();
    expect(sent[0].text).toContain("Type: Career");
    expect(sent[0].text).toContain("Match reasons:");
    expect(sent[0].text).toContain("Source: fixture-provider");
    expect(sent[0].text).toContain("Uncertainty:");
    expect(sent[0].text).toContain("https://app.example.com/workspace/radar?opportunity=opp-1");
    expect(sent[0].text).toContain("https://app.example.com/unsubscribe?token=");
    expect(sent[0].text).not.toContain("owner@example.com");
    expect(sent[0].html).not.toContain("Box");
    const outbox = getOutbox(sqlite, outboxId)!;
    expect(outbox.status).toBe("accepted");
    expect(outbox.providerMessageId).toBe("re_123");
    expect(outbox.deliveredAt).toBeNull();
  });

  it("retries an uncertain send with the same payload and idempotency key", async () => {
    const outboxId = queuedAlert();
    const before = getOutbox(sqlite, outboxId)!;
    const keys: string[] = [];
    const adapter: ResendAdapter = {
      async send(email) {
        keys.push(email.idempotencyKey);
        if (keys.length === 1) throw new ProviderError("TIMEOUT", "Timed out before a provider response.");
        return { id: "re_retry_ok" };
      },
    };
    const first = await dispatchOutbox(sqlite, outboxId, {
      now: () => NOTIFICATION_NOW,
      adapter,
      config: dispatchConfig(),
    });
    expect(first.retry).toBe(true);
    const waiting = getOutbox(sqlite, outboxId)!;
    expect(waiting.status).toBe("queued");
    expect(waiting.attemptCount).toBe(1);
    expect(waiting.payloadHash).toBe(before.payloadHash);
    const retryAt = new Date(NOTIFICATION_NOW.getTime() + (first.delayMs ?? 0));
    const second = await dispatchOutbox(sqlite, outboxId, {
      now: () => retryAt,
      adapter,
      config: dispatchConfig(),
    });
    expect(second.status).toBe("accepted");
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    expect(getOutbox(sqlite, outboxId)!.payloadHash).toBe(before.payloadHash);
  });

  it("does not automatically retry an uncertain send without verified idempotency forwarding", async () => {
    const outboxId = queuedAlert();
    const adapter: ResendAdapter = {
      async send() {
        throw new ProviderError("TIMEOUT", "Timed out.");
      },
    };
    const result = await dispatchOutbox(sqlite, outboxId, {
      now: () => NOTIFICATION_NOW,
      adapter,
      config: dispatchConfig({ idempotencyForwardingVerified: false }),
    });
    expect(result.retry).toBeUndefined();
    expect(result.status).toBe("unknown");
    expect(getOutbox(sqlite, outboxId)!.lastErrorCode).toBe("TIMEOUT");
    const paused = await dispatchOutbox(sqlite, outboxId, {
      now: () => NOTIFICATION_NOW,
      adapter,
      config: dispatchConfig({ idempotencyForwardingVerified: false }),
    });
    expect(paused.retry).toBeUndefined();
    expect(getOutbox(sqlite, outboxId)!.lastErrorCode).toBe("IDEMPOTENCY_NOT_VERIFIED");
  });

  it("pauses an uncertain send after the idempotency window", async () => {
    const outboxId = queuedAlert();
    const adapter: ResendAdapter = {
      async send() {
        throw new ProviderError("TIMEOUT", "Timed out.");
      },
    };
    await dispatchOutbox(sqlite, outboxId, {
      now: () => NOTIFICATION_NOW,
      adapter,
      config: dispatchConfig(),
    });
    sqlite
      .prepare("UPDATE notification_outbox SET window_expires_at = ? WHERE id = ?")
      .run(new Date(NOTIFICATION_NOW.getTime() - 1000).toISOString(), outboxId);
    const result = await dispatchOutbox(sqlite, outboxId, {
      now: () => NOTIFICATION_NOW,
      adapter,
      config: dispatchConfig(),
    });
    expect(result.status).toBe("unknown");
    expect(getOutbox(sqlite, outboxId)!.lastErrorCode).toBe("IDEMPOTENCY_WINDOW_EXPIRED");
  });

  it("pauses a retry when digest eligibility changes after an uncertain attempt", async () => {
    const seeded = seedNotificationWorkspace(sqlite, { cadence: "daily", timezone: "UTC" });
    seedOpportunity(sqlite, { workspaceId: seeded.workspaceId, opportunityId: "opp-1", trackIds: seeded.trackIds });
    seedOpportunity(sqlite, { workspaceId: seeded.workspaceId, opportunityId: "opp-2", trackIds: seeded.trackIds });
    queueEligibleAlert(sqlite, { workspaceId: "w1", opportunityId: "opp-1", now: NOTIFICATION_NOW });
    queueEligibleAlert(sqlite, { workspaceId: "w1", opportunityId: "opp-2", now: NOTIFICATION_NOW });
    const scheduled = sqlite
      .prepare("SELECT id, next_attempt_at FROM notification_outbox WHERE status = 'scheduled'")
      .get() as { id: string; next_attempt_at: string };
    const due = new Date(scheduled.next_attempt_at);
    let calls = 0;
    const adapter: ResendAdapter = {
      async send() {
        calls += 1;
        throw new ProviderError("TIMEOUT", "Timed out.");
      },
    };
    const first = await dispatchOutbox(sqlite, scheduled.id, {
      now: () => due,
      adapter,
      config: dispatchConfig(),
    });
    expect(first.retry).toBe(true);
    const before = getOutbox(sqlite, scheduled.id)!;
    sqlite.prepare("UPDATE opportunities SET stage = 'dismissed' WHERE id = 'opp-1'").run();
    const second = await dispatchOutbox(sqlite, scheduled.id, {
      now: () => new Date(due.getTime() + 60_000),
      adapter,
      config: dispatchConfig(),
    });
    expect(second.status).toBe("unknown");
    expect(calls).toBe(1);
    expect(getOutbox(sqlite, scheduled.id)!.payloadHash).toBe(before.payloadHash);
    expect(getOutbox(sqlite, scheduled.id)!.idempotencyKey).toBe(before.idempotencyKey);
    expect(getOutbox(sqlite, scheduled.id)!.lastErrorCode).toBe("OPPORTUNITY_NO_LONGER_ELIGIBLE");
  });

  it("marks permanent provider errors as failed without retrying", async () => {
    const outboxId = queuedAlert();
    const adapter: ResendAdapter = {
      async send() {
        throw new ProviderError("AUTHENTICATION_FAILED", "Bad key.");
      },
    };
    const result = await dispatchOutbox(sqlite, outboxId, {
      now: () => NOTIFICATION_NOW,
      adapter,
      config: dispatchConfig(),
    });
    expect(result.status).toBe("failed");
    expect(getOutbox(sqlite, outboxId)!.status).toBe("failed");
    expect(getOutbox(sqlite, outboxId)!.attemptCount).toBe(1);
  });
});
