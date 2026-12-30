import crypto from "node:crypto";
import fs from "node:fs";
import type Database from "better-sqlite3";
import { getConnectorHealth } from "@/integrations/gateway";
import type { ConnectorState, ConnectorHealth } from "@/integrations/connector-health";
import { isDurablePath } from "@/lib/config";

export const READINESS_CONNECTORS = ["box", "tavily", "gemini", "github"] as const;
export type ReadinessConnectorName = (typeof READINESS_CONNECTORS)[number];

export type ReadinessRuntimeKind = "sprite" | "fly-machine" | "local" | "unknown";

export interface RuntimeReadiness {
  runtime: {
    kind: ReadinessRuntimeKind;
    name: string;
    source: "environment";
  };
  storage: {
    state: "ready" | "unavailable";
    durableRootConfigured: boolean;
    writable: boolean;
    integrity: "ok" | "failed" | "unchecked";
  };
  worker: {
    embedded: boolean;
    state: "enabled" | "disabled" | "active" | "idle" | "unknown";
    lastActivityAt: string | null;
  };
  connectors: Array<{
    name: string;
    state: ConnectorState;
    reason: string | null;
  }>;
  lastScheduledDiscovery: {
    id: string;
    status: string;
    finishedAt: string | null;
    jobId: string;
  } | null;
}

export interface ReadinessOptions {
  env?: NodeJS.ProcessEnv;
  now?: Date;
  discoverConnectors?: () => Promise<ConnectorHealth[]>;
}

const RUNTIME_KINDS: ReadonlySet<string> = new Set([
  "sprite",
  "fly-machine",
  "local",
  "unknown",
]);
const WORKER_ACTIVE_WINDOW_MS = 2 * 60_000;

function runtimeInfo(env: NodeJS.ProcessEnv): RuntimeReadiness["runtime"] {
  const configured = env.PROSPECT_RADAR_RUNTIME_KIND?.trim();
  const kind: ReadinessRuntimeKind =
    configured && RUNTIME_KINDS.has(configured) ? (configured as ReadinessRuntimeKind) : "unknown";
  const explicitName = env.PROSPECT_RADAR_RUNTIME_NAME?.trim();
  const flyName = env.FLY_APP_NAME?.trim();
  const name =
    explicitName ||
    (kind === "fly-machine" || kind === "sprite" ? flyName : undefined) ||
    (kind === "local" ? "local" : kind === "unknown" ? "unknown" : kind);
  return { kind, name, source: "environment" };
}

function storageInfo(
  env: NodeJS.ProcessEnv,
): { storage: RuntimeReadiness["storage"]; dataDir: string | null } {
  const root = env.PROSPECT_RADAR_DURABLE_ROOT ?? "/data";
  const dataDir = env.PROSPECT_RADAR_DATA_DIR ?? "/data/prospect-radar";
  const durableRootConfigured = isDurablePath(dataDir, root);
  let writable = false;
  if (durableRootConfigured) {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      const probePath = `${dataDir}/.readiness-${crypto.randomUUID()}`;
      fs.writeFileSync(probePath, "ok", { flag: "wx" });
      fs.unlinkSync(probePath);
      writable = true;
    } catch {
      writable = false;
    }
  }
  return {
    storage: {
      state: durableRootConfigured && writable ? "ready" : "unavailable",
      durableRootConfigured,
      writable,
      integrity: "unchecked",
    },
    dataDir: durableRootConfigured ? dataDir : null,
  };
}

function publicReason(state: ConnectorState): string | null {
  switch (state) {
    case "connected":
      return null;
    case "setup":
      return "Connect this provider in Fly for the Sprite.";
    case "restricted":
      return "The connector is authorized, but its policy does not allow the required access.";
    case "reauthorization":
      return "The stored authorization needs renewal.";
    default:
      return "Connector discovery is unavailable in this runtime.";
  }
}

function workerInfo(
  sqlite: Database.Database,
  workspaceId: string,
  env: NodeJS.ProcessEnv,
  now: Date,
): RuntimeReadiness["worker"] {
  const embedded = env.PR_DISABLE_EMBEDDED_WORKER !== "1";
  const latest = sqlite
    .prepare("SELECT MAX(updated_at) AS at FROM jobs WHERE workspace_id = ?")
    .get(workspaceId) as { at: string | null } | undefined;
  const lastActivityAt = latest?.at ?? null;
  if (!embedded) {
    return { embedded, state: "disabled", lastActivityAt };
  }
  const lastActivity = lastActivityAt ? Date.parse(lastActivityAt) : Number.NaN;
  const active = Number.isFinite(lastActivity) && now.getTime() - lastActivity <= WORKER_ACTIVE_WINDOW_MS;
  return { embedded, state: active ? "active" : "idle", lastActivityAt };
}

function lastScheduledDiscovery(
  sqlite: Database.Database,
  workspaceId: string,
): RuntimeReadiness["lastScheduledDiscovery"] {
  const row = sqlite
    .prepare(
      `SELECT r.id AS run_id, r.status AS status, r.updated_at AS updated_at, j.id AS job_id
       FROM jobs j
       JOIN run_jobs rj ON rj.job_id = j.id
       JOIN runs r ON r.id = rj.run_id
       WHERE j.workspace_id = ? AND r.workspace_id = ? AND j.dedupe_key LIKE '%:automation:%'
       ORDER BY j.created_at DESC, j.id DESC
       LIMIT 1`,
    )
    .get(workspaceId, workspaceId) as
    | { run_id: string; status: string; updated_at: string; job_id: string }
    | undefined;
  if (!row) return null;
  const finished =
    row.status === "completed" ||
    row.status === "completed_with_errors" ||
    row.status === "failed";
  return {
    id: row.run_id,
    status: row.status,
    finishedAt: finished ? row.updated_at : null,
    jobId: row.job_id,
  };
}

function normalizeConnectors(health: ConnectorHealth[]): RuntimeReadiness["connectors"] {
  const byName = new Map(health.map((entry) => [entry.name, entry]));
  return READINESS_CONNECTORS.map((name) => {
    const found = byName.get(name);
    const state: ConnectorState = found?.state ?? "setup";
    return { name, state, reason: publicReason(state) };
  });
}

export async function getRuntimeReadiness(
  sqlite: Database.Database,
  workspaceId: string,
  options: ReadinessOptions = {},
): Promise<RuntimeReadiness> {
  const env = options.env ?? process.env;
  const now = options.now ?? new Date();
  const { storage } = storageInfo(env);
  const discover = options.discoverConnectors ?? (() => getConnectorHealth({ providers: [...READINESS_CONNECTORS] }));
  let health: ConnectorHealth[] = [];
  try {
    health = await discover();
  } catch {
    health = [];
  }
  return {
    runtime: runtimeInfo(env),
    storage,
    worker: workerInfo(sqlite, workspaceId, env, now),
    connectors: normalizeConnectors(health),
    lastScheduledDiscovery: lastScheduledDiscovery(sqlite, workspaceId),
  };
}
