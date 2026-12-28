import type Database from "better-sqlite3";
import crypto from "node:crypto";

export interface EvidencePacket {
  opportunityId: string;
  facts: string[];
  gaps: string[];
}

export function buildPacket(opportunityId: string, facts: string[], available: string[]): EvidencePacket {
  const gaps = facts.filter((f) => !available.includes(f));
  return { opportunityId, facts, gaps };
}

export function persistPacket(sqlite: Database.Database, packet: EvidencePacket): string {
  const id = crypto.randomUUID();
  sqlite.prepare("INSERT INTO packets (id, opportunity_id, facts_json, gaps_json, created_at) VALUES (?, ?, ?, ?, ?)").run(
    id, packet.opportunityId, JSON.stringify(packet.facts), JSON.stringify(packet.gaps), new Date().toISOString()
  );
  return id;
}
