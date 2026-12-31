import { NextResponse } from "next/server";
import {
  isPostgresStagingEnabled,
  isPostgresStagingWorkerEnabled,
} from "@/db/postgres/config";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { getDatabase } from "@/lib/db";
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

async function readSqliteHealth(): Promise<OperationalHealth> {
  let reachable = false;
  try {
    getDatabase().sqlite.prepare("SELECT 1").get();
    reachable = true;
  } catch {
    reachable = false;
  }
  return evaluateOperationalHealth({
    runtime: "sqlite",
    now: new Date(),
    databaseReachable: reachable,
    workerExpected: true,
    workerTelemetry: "unavailable",
    heartbeatAgeSeconds: null,
    oldestQueuedAgeSeconds: null,
    thresholds: operationalHealthThresholds(),
  });
}

async function readHealth(): Promise<OperationalHealth> {
  if (!isPostgresStagingEnabled()) return readSqliteHealth();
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
