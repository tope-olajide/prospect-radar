import path from "node:path";
import { databaseFilePath, runtimeConfig } from "@/lib/config";
import { backupDatabase } from "@/lib/sqlite-backup";

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function filenameTimestamp(date: Date): string {
  return date.toISOString().replace(/[:.]/g, "-");
}

async function main() {
  const now = new Date();
  const sourcePath =
    argument("--db") ?? databaseFilePath(runtimeConfig.PROSPECT_RADAR_DATA_DIR);
  const destinationPath =
    argument("--out") ??
    path.join(
      runtimeConfig.PROSPECT_RADAR_DURABLE_ROOT,
      "backups",
      `prospect-radar-${filenameTimestamp(now)}.sqlite`,
    );

  const result = await backupDatabase({ sourcePath, destinationPath, now });
  console.log(
    JSON.stringify(
      {
        backup: destinationPath,
        ...result,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "The database backup failed.");
  process.exit(1);
});
