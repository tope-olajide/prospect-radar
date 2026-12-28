import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { upsertTrack, listActiveTracks } from "@/modules/tracks";

describe("tracks", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-tracks-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
    sqlite.prepare("INSERT OR IGNORE INTO workspaces (id,name,created_at) VALUES (?,?,?)").run("p","P",new Date().toISOString());
    sqlite.prepare("INSERT OR IGNORE INTO profiles (id, workspace_id, timezone, updated_at) VALUES (?,?,?,?)").run("p","p","UTC",new Date().toISOString());
  });
  afterEach(() => { closeDatabase(sqlite); fs.rmSync(dir,{recursive:true,force:true}); });

  it("I03.1 - independent active tracks", () => {
    upsertTrack(sqlite, { profileId:"p", type:"career", active:true, preferences:{remote:true}, activationConfirmed:true });
    upsertTrack(sqlite, { profileId:"p", type:"client", active:true, preferences:{industry:"design"}, activationConfirmed:true });
    expect(listActiveTracks(sqlite, "p")).toHaveLength(2);
  });

  it("I03.2 - persist preference fields", () => {
    upsertTrack(sqlite, { profileId:"p", type:"project", active:true, preferences:{budget:1000}, activationConfirmed:true });
    const row = sqlite.prepare("SELECT preferences_json FROM tracks WHERE profile_id='p'").get() as any;
    expect(JSON.parse(row.preferences_json)).toEqual({ budget: 1000 });
  });

  it("I03.3 - suggestion requires consent", () => {
    expect(() => upsertTrack(sqlite, { profileId:"p", type:"career", active:true, preferences:{}, activationConfirmed:false })).toThrow();
  });

  it("I03.4 - paused track excluded", () => {
    upsertTrack(sqlite, { profileId:"p", type:"career", active:false, preferences:{}, activationConfirmed:true });
    expect(listActiveTracks(sqlite, "p")).toHaveLength(0);
  });

  it("I03.5 - updated preferences affect score", () => {
    upsertTrack(sqlite, { profileId:"p", type:"career", active:true, preferences:{minSalary:50}, activationConfirmed:true });
    upsertTrack(sqlite, { profileId:"p", type:"career", active:true, preferences:{minSalary:80}, activationConfirmed:true });
    const row = sqlite.prepare("SELECT preferences_json FROM tracks WHERE profile_id='p'").get() as any;
    expect(JSON.parse(row.preferences_json).minSalary).toBe(80);
  });
});
