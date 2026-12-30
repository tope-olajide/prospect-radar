import Database from "better-sqlite3";

export const LEGACY_2B_TABLES = [
  "evidence_files",
  "evidence_items",
  "fact_evidence",
  "review_flags",
  "opportunities",
  "opportunity_tracks",
  "source_observations",
  "business_signals",
  "provider_contributions",
  "generated_documents",
  "generated_document_facts",
  "packets",
  "document_revisions",
  "provider_policies",
  "provider_cache",
  "connector_readiness",
  "usage_ledger",
  "jobs",
  "runs",
  "run_jobs",
  "run_steps",
  "outbox",
  "worker_leases",
] as const;

export type LegacyTable2B = (typeof LEGACY_2B_TABLES)[number];
export type LegacyRow2B = Record<string, unknown>;
export type LegacySnapshot2B = Record<LegacyTable2B, LegacyRow2B[]>;

export class LegacySnapshot2BError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LegacySnapshot2BError";
  }
}

export function readLegacySnapshot2B(sourcePath: string): LegacySnapshot2B {
  const sqlite = new Database(sourcePath, { readonly: true, fileMustExist: true });
  try {
    const present = new Set(
      (
        sqlite
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
          .all() as { name: string }[]
      ).map((row) => row.name),
    );
    const missing = LEGACY_2B_TABLES.filter((table) => !present.has(table));
    if (missing.length > 0) {
      throw new LegacySnapshot2BError(
        `The SQLite snapshot is missing batch 2B tables: ${missing.join(", ")}`,
      );
    }

    const snapshot = {} as LegacySnapshot2B;
    for (const table of LEGACY_2B_TABLES) {
      snapshot[table] = sqlite
        .prepare(`SELECT * FROM ${table} ORDER BY rowid`)
        .all() as LegacyRow2B[];
    }
    return snapshot;
  } finally {
    sqlite.close();
  }
}
