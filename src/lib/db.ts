import { openDatabase } from "@/db/client";
import { runtimeConfig, databaseFilePath } from "@/lib/config";

let cached: ReturnType<typeof openDatabase> | null = null;

export function getDatabase() {
  if (!cached) {
    cached = openDatabase(databaseFilePath(runtimeConfig.PROSPECT_RADAR_DATA_DIR));
  }
  return cached;
}
