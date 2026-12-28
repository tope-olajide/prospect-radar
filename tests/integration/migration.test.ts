import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { openDatabase, closeDatabase } from "@/db/client";

describe("migration", () => {
  function tmpDb(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-mig-"));
    return path.join(dir, "t.sqlite");
  }

  it("rejects a database newer than the application supports", () => {
    const file = tmpDb();
    const { sqlite } = openDatabase(file);
    sqlite.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)").run(999, new Date().toISOString());
    closeDatabase(sqlite);
    expect(() => openDatabase(file)).toThrow(/newer than application supports/);
  });

  it("rejects orphaned profile_id during legacy upgrade", () => {
    const file = tmpDb();
    // Build a legacy DB: workspaces + tracks with orphan profile_id, no schema_migrations
    const db = new Database(file);
    db.pragma("journal_mode = WAL");
    db.exec(`CREATE TABLE workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL);`);
    db.exec(`CREATE TABLE tracks (id TEXT PRIMARY KEY, profile_id TEXT NOT NULL, type TEXT NOT NULL, active TEXT NOT NULL, preferences_json TEXT NOT NULL, scoring_weights_json TEXT NOT NULL, search_strategy_json TEXT NOT NULL, updated_at TEXT NOT NULL);`);
    db.prepare("INSERT INTO workspaces (id,name,created_at) VALUES (?,?,?)").run("w1","W",new Date().toISOString());
    db.prepare("INSERT INTO tracks (id,profile_id,type,active,preferences_json,scoring_weights_json,search_strategy_json,updated_at) VALUES (?,?,?,?,?,?,?,?)").run("t1","ghost","career","true","{}","{}","{}",new Date().toISOString());
    db.close();
    expect(() => openDatabase(file)).toThrow(/orphaned profile_id/);
  });

  it("upgrades a legacy database and creates profiles", () => {
    const file = tmpDb();
    const db = new Database(file);
    db.pragma("journal_mode = WAL");
    db.exec(`CREATE TABLE workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL);`);
    db.exec(`CREATE TABLE tracks (id TEXT PRIMARY KEY, profile_id TEXT NOT NULL, type TEXT NOT NULL, active TEXT NOT NULL, preferences_json TEXT NOT NULL, scoring_weights_json TEXT NOT NULL, search_strategy_json TEXT NOT NULL, updated_at TEXT NOT NULL);`);
    db.prepare("INSERT INTO workspaces (id,name,created_at) VALUES (?,?,?)").run("w1","W",new Date().toISOString());
    db.prepare("INSERT INTO tracks (id,profile_id,type,active,preferences_json,scoring_weights_json,search_strategy_json,updated_at) VALUES (?,?,?,?,?,?,?,?)").run("t1","w1","career","true","{}","{}","{}",new Date().toISOString());
    db.close();
    const { sqlite } = openDatabase(file);
    const row = sqlite.prepare("SELECT id FROM profiles WHERE id = ?").get("w1");
    expect(row).toBeTruthy();
    closeDatabase(sqlite);
  });
});
