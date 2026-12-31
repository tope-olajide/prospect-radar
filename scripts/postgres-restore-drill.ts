import { inspectRestoreTarget } from "../src/db/postgres/restore-drill";
import { createPostgresPool } from "../src/db/postgres/pool";

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index < 0) return undefined;
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(name + " requires a value");
  }
  return value;
}

async function main() {
  if (process.argv.includes("--help")) {
    console.log(
      "Usage: npm run postgres:restore-drill -- --marker-workspace <uuid> --recovery-point <ISO> [--last-write-at <ISO>]\n" +
        "Requires POSTGRES_RESTORE_DRILL_URL pointing at the restored branch only\n" +
        "(never the production runtime or migration URL). Prints aggregate\n" +
        "counts, recovery point and data-loss window only; no row content or credentials.",
    );
    return;
  }
  const restoredUrl = process.env.POSTGRES_RESTORE_DRILL_URL?.trim();
  if (!restoredUrl) throw new Error("Set POSTGRES_RESTORE_DRILL_URL to the restored branch URL");
  const markerWorkspaceId = argument("--marker-workspace")?.trim();
  const recoveryPoint = argument("--recovery-point")?.trim();
  const lastSourceWriteAt = argument("--last-write-at")?.trim();
  if (!markerWorkspaceId) throw new Error("Provide --marker-workspace");
  if (!recoveryPoint) throw new Error("Provide --recovery-point");

  const pool = createPostgresPool({ connectionString: restoredUrl, max: 1 });
  try {
    const report = await inspectRestoreTarget(pool, {
      markerWorkspaceId,
      recoveryPoint,
      lastSourceWriteAt,
    });
    console.log(JSON.stringify(report, null, 2));
    if (!report.verified) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(
    "Restore drill verification failed:",
    error instanceof Error ? error.message : "Unknown error",
  );
  process.exit(1);
});
