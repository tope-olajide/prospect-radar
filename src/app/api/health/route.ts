import { NextResponse } from "next/server";
import { isPostgresStagingWorkerEnabled } from "@/db/postgres/config";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import {
  evaluateOperationalHealth,
  operationalHealthThresholds,
  type OperationalHealth,
} from "@/modules/operations/health";
import { readPostgresOperationalHealth } from "@/modules/operations/postgres-health";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

async function readHealth(): Promise<OperationalHealth> {
  const workerExpected = isPostgresStagingWorkerEnabled();
  try {
    return await readPostgresOperationalHealth(getPostgresStagingPool(), {
      workerExpected,
    });
  } catch {
    return evaluateOperationalHealth({
      runtime: "postgres",
      now: new Date(),
      databaseReachable: false,
      workerExpected,
      heartbeatAgeSeconds: null,
      oldestQueuedAgeSeconds: null,
      thresholds: operationalHealthThresholds(),
    });
  }
}

export async function GET() {
  const health = await readHealth();
  return NextResponse.json(health, {
    status: health.status === "unhealthy" ? 503 : 200,
    headers: NO_STORE,
  });
}
