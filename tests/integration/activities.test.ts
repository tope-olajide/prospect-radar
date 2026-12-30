import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import { listTimeline, recordActivity } from "@/modules/followups";
import { seedBaseline, seedSecondWorkspace } from "./preparation-fixtures";

describe("opportunity activities", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-activities-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("records source and delivery state distinctly instead of claiming a message was sent", () => {
    const seed = seedBaseline(sqlite, { workspaceId: "w1" });
    recordActivity(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
      type: "outreach",
      text: "Prepared an outreach draft.",
      sourceAttribution: "manual draft",
      deliveryState: "draft",
    });
    recordActivity(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
      type: "outreach",
      text: "Owner sent the message from their email client.",
      sourceAttribution: "owner confirmation",
      deliveryState: "sent",
    });
    const timeline = listTimeline(sqlite, seed.workspaceId, seed.opportunityId);
    expect(timeline.map((activity) => activity.deliveryState)).toEqual(["sent", "draft"]);
    expect(timeline.every((activity) => activity.sourceAttribution)).toBe(true);
    expect(timeline[0].text).not.toMatch(/app sent|delivered by prospect radar/i);
  });

  it("refuses activity for another workspace's opportunity", () => {
    const seed = seedBaseline(sqlite, { workspaceId: "w1" });
    const other = seedSecondWorkspace(sqlite);
    expect(() =>
      recordActivity(sqlite, {
        workspaceId: other.workspaceId,
        opportunityId: seed.opportunityId,
        type: "note",
        text: "Cross-workspace write",
      }),
    ).toThrowError(expect.objectContaining({ code: "OPPORTUNITY_NOT_FOUND" }));
    expect(listTimeline(sqlite, seed.workspaceId, seed.opportunityId)).toHaveLength(0);
  });
});
