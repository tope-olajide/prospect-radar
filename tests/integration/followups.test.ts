import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import {
  createContact,
  createFollowup,
  listDueFollowups,
  listTimeline,
  setContactDoNotContact,
  suggestFollowupTiming,
  updateFollowup,
} from "@/modules/followups";
import { seedBaseline, seedSecondWorkspace } from "./preparation-fixtures";

describe("follow-ups and contacts", () => {
  let sqlite: Database.Database;
  let dir: string;
  const past = "2026-01-01T10:00:00.000Z";
  const now = "2026-01-02T10:00:00.000Z";

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-followup-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("keeps two contacts with the same name distinct and stores UTC plus the original time zone", () => {
    const seed = seedBaseline(sqlite, { workspaceId: "w1" });
    const first = createContact(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
      name: "Alex",
    });
    const second = createContact(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
      name: "Alex",
    });
    expect(first.id).not.toBe(second.id);
    const followup = createFollowup(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
      contactId: first.id,
      dueAt: "2026-02-01T09:30:00+01:00",
      timezone: "Africa/Lagos",
      reason: "Check in after applying",
    });
    expect(followup.dueAt).toBe("2026-02-01T08:30:00.000Z");
    expect(followup.timezone).toBe("Africa/Lagos");
    expect(followup.contactId).toBe(first.id);
    expect(followup.contactName).toBe("Alex");
  });

  it("shows a past-due reminder only until it is completed or dismissed", () => {
    const seed = seedBaseline(sqlite, { workspaceId: "w1" });
    const followup = createFollowup(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
      dueAt: past,
      timezone: "UTC",
      reason: "Call back",
    });
    expect(listDueFollowups(sqlite, seed.workspaceId, now)).toHaveLength(1);
    expect(
      listDueFollowups(sqlite, seed.workspaceId, "2025-12-31T10:00:00.000Z"),
    ).toHaveLength(0);
    const completed = updateFollowup(sqlite, {
      workspaceId: seed.workspaceId,
      id: followup.id,
      action: "complete",
    });
    expect(completed.status).toBe("completed");
    expect(listDueFollowups(sqlite, seed.workspaceId, now)).toHaveLength(0);
    expect(
      listTimeline(sqlite, seed.workspaceId, seed.opportunityId).some(
        (activity) => activity.type === "followup_completed",
      ),
    ).toBe(true);
  });

  it("suppresses due reminders after do-not-contact and keeps them suppressed when restored", () => {
    const seed = seedBaseline(sqlite, { workspaceId: "w1" });
    const contact = createContact(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
      name: "Alex",
      email: "alex@example.com",
    });
    const followup = createFollowup(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
      contactId: contact.id,
      dueAt: past,
    });
    setContactDoNotContact(sqlite, {
      workspaceId: seed.workspaceId,
      contactId: contact.id,
      doNotContact: true,
    });
    expect(listDueFollowups(sqlite, seed.workspaceId, now)).toHaveLength(0);
    setContactDoNotContact(sqlite, {
      workspaceId: seed.workspaceId,
      contactId: contact.id,
      doNotContact: false,
    });
    expect(listDueFollowups(sqlite, seed.workspaceId, now)).toHaveLength(0);
    const stored = sqlite
      .prepare("SELECT status, suppressed FROM followups WHERE id = ?")
      .get(followup.id) as { status: string; suppressed: number };
    expect(stored.status).toBe("suppressed");
    expect(stored.suppressed).toBe(1);
  });

  it("records reschedule, changed time zone, and cross-workspace denial", () => {
    const seed = seedBaseline(sqlite, { workspaceId: "w1" });
    const followup = createFollowup(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
      dueAt: past,
      timezone: "UTC",
    });
    const moved = updateFollowup(sqlite, {
      workspaceId: seed.workspaceId,
      id: followup.id,
      action: "reschedule",
      dueAt: "2026-03-01T10:00:00+02:00",
      timezone: "Africa/Johannesburg",
    });
    expect(moved.dueAt).toBe("2026-03-01T08:00:00.000Z");
    expect(moved.timezone).toBe("Africa/Johannesburg");
    const other = seedSecondWorkspace(sqlite);
    expect(() =>
      createFollowup(sqlite, {
        workspaceId: other.workspaceId,
        opportunityId: seed.opportunityId,
        dueAt: now,
      }),
    ).toThrowError(expect.objectContaining({ code: "OPPORTUNITY_NOT_FOUND" }));
    expect(() =>
      updateFollowup(sqlite, {
        workspaceId: other.workspaceId,
        id: followup.id,
        action: "dismiss",
      }),
    ).toThrowError(expect.objectContaining({ code: "FOLLOWUP_NOT_FOUND" }));
  });

  it("suggests an editable time from the last confirmed interaction and known deadline", () => {
    const seed = seedBaseline(sqlite, { workspaceId: "w1" });
    sqlite
      .prepare("UPDATE opportunities SET deadline_at = ? WHERE id = ?")
      .run("2026-04-01T00:00:00.000Z", seed.opportunityId);
    const suggestion = suggestFollowupTiming(sqlite, seed.workspaceId, seed.opportunityId);
    expect(new Date(suggestion.dueAt).toISOString()).toBe(suggestion.dueAt);
    expect(suggestion.timezone).toBe("UTC");
    expect(suggestion.reason).toMatch(/deadline|interaction/i);
  });
});
