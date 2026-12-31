export type HealthCheckStatus =
  | "ok"
  | "unavailable"
  | "stale"
  | "missing"
  | "disabled"
  | "unverified"
  | "backlog";

export type OperationalHealth = {
  status: "ok" | "degraded" | "unhealthy";
  runtime: "postgres" | "sqlite" | "unknown";
  checks: {
    app: "ok";
    database: "ok" | "unavailable";
    worker: HealthCheckStatus;
    queue: HealthCheckStatus;
  };
  observedAt: string;
  heartbeatAgeSeconds: number | null;
  oldestQueuedAgeSeconds: number | null;
};

export type HealthThresholds = {
  workerStaleSeconds: number;
  queueBacklogSeconds: number;
};

function boundedSeconds(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(5, Math.min(86_400, Math.trunc(parsed)));
}

export function operationalHealthThresholds(
  env: Record<string, string | undefined> = process.env,
): HealthThresholds {
  return {
    workerStaleSeconds: boundedSeconds(env.HEALTH_WORKER_STALE_SECONDS, 90),
    queueBacklogSeconds: boundedSeconds(env.HEALTH_QUEUE_BACKLOG_SECONDS, 900),
  };
}

export function evaluateOperationalHealth(input: {
  runtime: OperationalHealth["runtime"];
  now: Date;
  databaseReachable: boolean;
  workerExpected: boolean;
  /** "unavailable" is used for runtimes without a heartbeat source (SQLite). */
  workerTelemetry?: "heartbeat" | "unavailable";
  heartbeatAgeSeconds: number | null;
  oldestQueuedAgeSeconds: number | null;
  thresholds?: HealthThresholds;
}): OperationalHealth {
  const thresholds = input.thresholds ?? operationalHealthThresholds({});
  const heartbeatAge =
    input.heartbeatAgeSeconds === null
      ? null
      : Math.max(0, Math.round(input.heartbeatAgeSeconds));
  const queueAge =
    input.oldestQueuedAgeSeconds === null
      ? null
      : Math.max(0, Math.round(input.oldestQueuedAgeSeconds));

  let worker: HealthCheckStatus;
  let queue: HealthCheckStatus;
  if (!input.databaseReachable) {
    worker = "unavailable";
    queue = "unavailable";
  } else if (input.workerTelemetry === "unavailable") {
    worker = "unverified";
    queue = "unverified";
  } else {
    if (!input.workerExpected) {
      worker = "disabled";
    } else if (heartbeatAge === null) {
      worker = "missing";
    } else if (heartbeatAge > thresholds.workerStaleSeconds) {
      worker = "stale";
    } else {
      worker = "ok";
    }
    if (heartbeatAge === null) {
      queue = "unverified";
    } else if (queueAge === null) {
      queue = "ok";
    } else if (queueAge > thresholds.queueBacklogSeconds) {
      queue = "backlog";
    } else {
      queue = "ok";
    }
  }

  let status: OperationalHealth["status"] = "ok";
  if (!input.databaseReachable) {
    status = "unhealthy";
  } else if (worker === "stale" || worker === "missing") {
    status = "unhealthy";
  } else if (worker === "disabled" || worker === "unverified" || queue === "backlog") {
    status = "degraded";
  }

  return {
    status,
    runtime: input.runtime,
    checks: {
      app: "ok",
      database: input.databaseReachable ? "ok" : "unavailable",
      worker,
      queue,
    },
    observedAt: input.now.toISOString(),
    heartbeatAgeSeconds: heartbeatAge,
    oldestQueuedAgeSeconds: queueAge,
  };
}
