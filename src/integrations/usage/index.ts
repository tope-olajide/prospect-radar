import crypto from "node:crypto";
import type Database from "better-sqlite3";

export interface UsageEntry { provider: string; units: number; estimated: boolean; }

export function recordUsage(sqlite: Database.Database, entry: UsageEntry): void {
  sqlite.prepare("INSERT INTO usage_ledger (id, provider, units, estimated, created_at) VALUES (?, ?, ?, ?, ?)").run(
    crypto.randomUUID(), entry.provider, entry.units, entry.estimated ? 1 : 0, new Date().toISOString()
  );
}

export function getUsage(sqlite: Database.Database, provider: string): number {
  const row = sqlite.prepare("SELECT COALESCE(SUM(units),0) as total FROM usage_ledger WHERE provider = ?").get(provider) as any;
  return row.total;
}

export function checkLimit(sqlite: Database.Database, provider: string, limit: number): boolean {
  return getUsage(sqlite, provider) < limit;
}
