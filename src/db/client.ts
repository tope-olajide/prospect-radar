import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import * as schema from "./schema";
import { applyMigrations } from "./migrations";

export type ProspectDatabase = ReturnType<typeof drizzle<typeof schema>>;

export function openDatabase(filePath: string): { sqlite: Database.Database; db: ProspectDatabase } {
  mkdirSync(dirname(filePath), { recursive: true });
  const sqlite = new Database(filePath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  applyMigrations(sqlite, filePath);
  try { sqlite.exec("INSERT OR IGNORE INTO profiles (id, workspace_id, timezone, updated_at) SELECT id, id, 'UTC', datetime('now') FROM workspaces;"); } catch {};
  const db = drizzle(sqlite, { schema });
  return { sqlite, db };
}

export function closeDatabase(sqlite: Database.Database): void {
  sqlite.close();
}
