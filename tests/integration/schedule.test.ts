import { beforeEach, afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import {
  getSchedule,
  listSchedules,
  markScheduleRun,
  reconcileSchedule,
  scheduleWindowKey,
  upsertSchedule,
  validateCron,
} from "@/modules/settings/schedules";

describe("schedules", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-sched-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
  });
  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("persists a validated schedule and toggles it explicitly", () => {
    const saved = upsertSchedule(sqlite, {
      workspaceId: "w1",
      cron: "0 * * * *",
      timezone: "Africa/Lagos",
      enabled: true,
    });
    expect(saved.enabled).toBe(true);
    expect(saved.timezone).toBe("Africa/Lagos");
    expect(saved.revision).toBe(1);
    const disabled = upsertSchedule(sqlite, {
      workspaceId: "w1",
      cron: "0 * * * *",
      timezone: "Africa/Lagos",
      enabled: false,
    });
    expect(disabled.enabled).toBe(false);
    expect(listSchedules(sqlite, "w1")).toHaveLength(1);
    expect(() => validateCron("not a cron")).toThrow();
  });

  it("increments revision when the window definition changes", () => {
    upsertSchedule(sqlite, { workspaceId: "w1", cron: "0 * * * *", timezone: "UTC", enabled: true });
    const changed = upsertSchedule(sqlite, {
      workspaceId: "w1",
      cron: "30 * * * *",
      timezone: "UTC",
      enabled: true,
    });
    expect(changed.revision).toBe(2);
    expect(changed.platformStatus).toBe("pending");
  });

  it("dedupes one wake per local timezone window", () => {
    upsertSchedule(sqlite, {
      workspaceId: "w1",
      cron: "0 9 * * *",
      timezone: "Africa/Lagos",
      enabled: true,
    });
    const schedule = getSchedule(sqlite, "w1", "w1") as NonNullable<ReturnType<typeof getSchedule>>;
    const key = scheduleWindowKey(schedule, new Date("2026-01-15T08:00:00.000Z"));
    expect(key).toContain("Africa/Lagos:2026-01-15T09:00");
    expect(markScheduleRun(sqlite, "w1", schedule.id, key, "started")).toBe(true);
    expect(markScheduleRun(sqlite, "w1", schedule.id, key, "started")).toBe(false);
  });

  it("uses the daylight-saving offset when naming the local window", () => {
    const winter = { cron: "0 9 * * *", timezone: "America/New_York" };
    expect(scheduleWindowKey(winter, new Date("2026-01-15T14:00:00.000Z"))).toBe(
      "America/New_York:2026-01-15T09:00",
    );
    expect(scheduleWindowKey(winter, new Date("2026-03-09T13:00:00.000Z"))).toBe(
      "America/New_York:2026-03-09T09:00",
    );
  });

  it("records a partial replacement when creating the new automation fails", async () => {
    const schedule = upsertSchedule(sqlite, {
      workspaceId: "w1",
      cron: "0 9 * * *",
      timezone: "UTC",
      enabled: true,
    });
    sqlite
      .prepare("UPDATE schedules SET automation_id = 'old-id', platform_status = 'active' WHERE id = ?")
      .run(schedule.id);
    sqlite
      .prepare("UPDATE schedules SET timezone = 'Africa/Lagos', revision = 2 WHERE id = ?")
      .run(schedule.id);
    let paused = false;
    const result = await reconcileSchedule(sqlite, "w1", schedule.id, {
      async list() {
        return [{ id: "old-id", name: `prospect-radar-${schedule.id}`, cron: "0 9 * * *", timezone: "UTC", state: "active" as const }];
      },
      async pause() {
        paused = true;
      },
      async create() {
        throw new Error("Fly API unavailable");
      },
      async verify() {
        return false;
      },
    });
    expect(paused).toBe(true);
    expect(result.schedule.platformStatus).toBe("partial");
    expect(result.schedule.replacement?.oldAutomationId).toBe("old-id");
    expect(result.schedule.lastError).toContain("Fly API unavailable");
  });

  it("replaces a timezone automation only after recording the replacement intent", async () => {
    const schedule = upsertSchedule(sqlite, {
      workspaceId: "w1",
      cron: "0 9 * * *",
      timezone: "UTC",
      enabled: true,
    });
    sqlite
      .prepare("UPDATE schedules SET automation_id = 'old-id', platform_status = 'active' WHERE id = ?")
      .run(schedule.id);
    const calls: string[] = [];
    const client = {
      async list() {
        return [{ id: "old-id", name: `prospect-radar-${schedule.id}`, cron: "0 9 * * *", timezone: "UTC", state: "active" as const }];
      },
      async pause(id: string) {
        calls.push(`pause:${id}`);
      },
      async create(input: { name: string; cron: string; timezone: string }) {
        calls.push(`create:${input.timezone}`);
        return { id: "new-id", name: input.name, cron: input.cron, timezone: input.timezone, state: "active" as const };
      },
      async verify() {
        return true;
      },
    };
    sqlite
      .prepare("UPDATE schedules SET timezone = 'Africa/Lagos', revision = 2 WHERE id = ?")
      .run(schedule.id);
    const result = await reconcileSchedule(sqlite, "w1", schedule.id, client);
    expect(result.schedule.automationId).toBe("new-id");
    expect(result.schedule.platformStatus).toBe("active");
    expect(result.schedule.replacement).toBeNull();
    expect(calls).toEqual(["pause:old-id", "create:Africa/Lagos"]);
  });

  it("surfaces an honest unavailable state without a configured Fly client", async () => {
    const schedule = upsertSchedule(sqlite, {
      workspaceId: "w1",
      cron: "0 9 * * *",
      enabled: true,
    });
    const result = await reconcileSchedule(sqlite, "w1", schedule.id, null);
    expect(result.schedule.platformStatus).toBe("unavailable");
    expect(result.schedule.lastError).toContain("not configured");
  });
});
