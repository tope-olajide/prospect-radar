import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { upsertSchedule, listSchedules } from "@/modules/settings/schedules";

describe("schedules", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(),"pr-sched-")); sqlite = openDatabase(path.join(dir,"t.sqlite")).sqlite; });
  afterEach(() => { closeDatabase(sqlite); fs.rmSync(dir,{recursive:true,force:true}); });

  it("I27.1 - persist schedule", () => {
    upsertSchedule(sqlite, { workspaceId: "w1", cron: "0 * * * *", enabled: true });
    const rows = listSchedules(sqlite, "w1") as any[];
    expect(rows).toHaveLength(1);
    expect(rows[0].cron).toBe("0 * * * *");
  });
  it("I27.2 - toggle disabled", () => {
    upsertSchedule(sqlite, { workspaceId: "w1", cron: "0 * * * *", enabled: false });
    const rows = listSchedules(sqlite, "w1") as any[];
    expect(rows[0].enabled).toBe(0);
  });
});
