import type { Pool } from "pg";
import { importLegacy2A, type Import2AReport } from "./import-2a";
import { importLegacy2B, type Import2BReport } from "./import-2b";

export type LegacyEtlVerificationReport = {
  dryRun: true;
  verified: true;
  batches: {
    "2A": Import2AReport;
    "2B"?: Import2BReport;
  };
};

/**
 * Re-run both legacy importers in dry-run mode against the target database.
 * Each importer opens a transaction, applies the snapshot, compares source and
 * target counts/digests/relationships and then rolls back. A mismatch throws,
 * so a returned report means zero unexplained differences.
 */
export async function verifyLegacyEtl(
  pool: Pool,
  options: { source2a: string; source2b?: string },
): Promise<LegacyEtlVerificationReport> {
  const report2a = await importLegacy2A(pool, {
    sourcePath: options.source2a,
    dryRun: true,
  });
  let report2b: Import2BReport | undefined;
  if (options.source2b) {
    report2b = await importLegacy2B(pool, {
      sourcePath: options.source2b,
      dryRun: true,
    });
  }
  return {
    dryRun: true,
    verified: true,
    batches: {
      "2A": report2a,
      ...(report2b ? { "2B": report2b } : {}),
    },
  };
}
