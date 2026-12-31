import { describe, expect, it } from "vitest";
import {
  evaluateOperationalHealth,
  operationalHealthThresholds,
} from "@/modules/operations/health";

const NOW = new Date("2026-12-31T12:00:00.000Z");

const base = {
  runtime: "postgres" as const,
  now: NOW,
  databaseReachable: true,
  workerExpected: true,
  heartbeatAgeSeconds: 10,
  oldestQueuedAgeSeconds: null,
};

describe("operations health evaluation", () => {
  it("uses bounded defaults for thresholds", () => {
    expect(operationalHealthThresholds({})).toEqual({
      workerStaleSeconds: 90,
      queueBacklogSeconds: 900,
    });
    expect(
      operationalHealthThresholds({
        HEALTH_WORKER_STALE_SECONDS: "1",
        HEALTH_QUEUE_BACKLOG_SECONDS: "999999",
      }),
    ).toEqual({ workerStaleSeconds: 5, queueBacklogSeconds: 86_400 });
    expect(
      operationalHealthThresholds({
        HEALTH_WORKER_STALE_SECONDS: "120",
        HEALTH_QUEUE_BACKLOG_SECONDS: "not-a-number",
      }),
    ).toEqual({ workerStaleSeconds: 120, queueBacklogSeconds: 900 });
  });

  it("reports ok when database, worker heartbeat and queue are healthy", () => {
    const health = evaluateOperationalHealth(base);
    expect(health.status).toBe("ok");
    expect(health.checks).toEqual({
      app: "ok",
      database: "ok",
      worker: "ok",
      queue: "ok",
    });
    expect(health.observedAt).toBe(NOW.toISOString());
  });

  it("reports unhealthy for missing or stale worker heartbeats", () => {
    const missing = evaluateOperationalHealth({ ...base, heartbeatAgeSeconds: null });
    expect(missing.status).toBe("unhealthy");
    expect(missing.checks.worker).toBe("missing");

    const stale = evaluateOperationalHealth({ ...base, heartbeatAgeSeconds: 91 });
    expect(stale.status).toBe("unhealthy");
    expect(stale.checks.worker).toBe("stale");
  });

  it("reports degraded when the worker is disabled or telemetry is unavailable", () => {
    const disabled = evaluateOperationalHealth({ ...base, workerExpected: false });
    expect(disabled.status).toBe("degraded");
    expect(disabled.checks.worker).toBe("disabled");

    const unknownRuntime = evaluateOperationalHealth({
      ...base,
      runtime: "unknown",
      workerTelemetry: "unavailable",
      heartbeatAgeSeconds: null,
    });
    expect(unknownRuntime.status).toBe("degraded");
    expect(unknownRuntime.checks.worker).toBe("unverified");
    expect(unknownRuntime.checks.queue).toBe("unverified");
  });

  it("reports backlog when the oldest queued job exceeds the threshold", () => {
    const backlog = evaluateOperationalHealth({ ...base, oldestQueuedAgeSeconds: 901 });
    expect(backlog.status).toBe("degraded");
    expect(backlog.checks.queue).toBe("backlog");
  });

  it("reports unhealthy when the database is unreachable", () => {
    const down = evaluateOperationalHealth({
      ...base,
      databaseReachable: false,
      heartbeatAgeSeconds: null,
      oldestQueuedAgeSeconds: null,
    });
    expect(down.status).toBe("unhealthy");
    expect(down.checks.database).toBe("unavailable");
    expect(down.checks.worker).toBe("unavailable");
    expect(down.checks.queue).toBe("unavailable");
  });
});
