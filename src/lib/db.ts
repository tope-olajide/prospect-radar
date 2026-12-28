import { openDatabase } from "@/db/client";
import { runtimeConfig } from "@/lib/config";

let cached: ReturnType<typeof openDatabase> | null = null;

export function getDatabase() {
  if (!cached) {
    cached = openDatabase(`${runtimeConfig.PROSPECT_RADAR_DATA_DIR}/prospect-radar.sqlite`);
  }
  return cached;
}
