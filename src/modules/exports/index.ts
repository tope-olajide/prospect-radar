import type Database from "better-sqlite3";

export class ExportError extends Error {
  constructor(
    public readonly code: "INVALID_RANGE",
    message: string,
    public readonly status = 422,
  ) {
    super(message);
    this.name = "ExportError";
  }
}

const SECRET_KEY = /(password|passwd|secret|token|authorization|cookie|credential|api[_-]?key|private[_-]?key|session)/i;
const PRIVATE_TEXT_KEY = /^(text|body|content|documentText|document_text|excerpt|note|notes|details|message|email|emailAddress|address|summary)$/i;

function redactString(value: string): string {
  return value
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email redacted]")
    .replace(
      /https?:\/\/[^\s)]*[?&](?:token|signature|sig|key|expires|se|sp|sv|sr|skoid|sktid|skt|ske|sks|skv)=[^\s)]*/gi,
      "[redacted signed URL]",
    )
    .replace(/https?:\/\/(?:[a-z0-9-]+\.)*(?:box|boxcloud)\.com\/[^\s)]*/gi, "[private Box link redacted]");
}

export function redactForShare(value: unknown): unknown {
  if (typeof value === "string") return redactString(value).slice(0, 2000);
  if (Array.isArray(value)) return value.map(redactForShare);
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY.test(key)) {
        output[key] = "[redacted]";
      } else if (PRIVATE_TEXT_KEY.test(key)) {
        output[key] = "[private content redacted]";
      } else {
        output[key] = redactForShare(item);
      }
    }
    return output;
  }
  return value;
}

export function separateShareable(summary: unknown): { shareable: unknown; local: unknown } {
  return { shareable: redactForShare(summary), local: summary };
}

export interface ExportInput {
  from?: string | null;
  to?: string | null;
  includePrivateLinks?: boolean;
}

export interface ExportBundle {
  localHistory: {
    workspaceId: string;
    range: { from: string; to: string };
    opportunities: Array<Record<string, unknown>>;
    outcomes: Array<Record<string, unknown>>;
    contributions: Array<Record<string, unknown>>;
  };
  shareableSummary: {
    range: { from: string; to: string };
    labels: { verified: string; fixture: string; unverified: string };
    contributions: Array<{
      provider: string;
      operation: string;
      outcome: string;
      evidenceStatus: "live-verified" | "fixture" | "unverified";
      verifiedArtifactRefs: string[];
      usage: { estimatedUnits: number; actualUnits: number | null; unit: string; provenance: string };
    }>;
  };
}

function dateValue(value: string | null, fallback: Date, end: boolean): string {
  if (!value) return fallback.toISOString();
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw new ExportError("INVALID_RANGE", "Choose valid export dates.");
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T${end ? "23:59:59.999" : "00:00:00.000"}Z`).toISOString();
  }
  return new Date(time).toISOString();
}

function parseStringArray(value: unknown): string[] {
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function artifactExists(sqlite: Database.Database, workspaceId: string, ref: string): boolean {
  const [kind, id] = ref.split(":");
  if (!kind || !id) return false;
  if (kind === "opportunity") {
    return Boolean(sqlite.prepare("SELECT 1 FROM opportunities WHERE id = ? AND workspace_id = ?").get(id, workspaceId));
  }
  if (kind === "observation") {
    return Boolean(sqlite.prepare("SELECT 1 FROM source_observations WHERE id = ? AND workspace_id = ?").get(id, workspaceId));
  }
  if (kind === "outcome") {
    return Boolean(sqlite.prepare("SELECT 1 FROM outcomes WHERE id = ? AND workspace_id = ?").get(id, workspaceId));
  }
  return false;
}

export function buildExport(
  sqlite: Database.Database,
  workspaceId: string,
  input: ExportInput = {},
  now = new Date(),
): ExportBundle {
  const from = dateValue(input.from ?? null, new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000), false);
  const to = dateValue(input.to ?? null, now, true);
  if (Date.parse(from) > Date.parse(to)) throw new ExportError("INVALID_RANGE", "The export start must be before the end.");

  const opportunities = sqlite
    .prepare(
      `SELECT id, title, source, type, stage, first_seen_at, created_at
       FROM opportunities WHERE workspace_id = ?
         AND COALESCE(first_seen_at, created_at) >= ? AND COALESCE(first_seen_at, created_at) <= ?
       ORDER BY COALESCE(first_seen_at, created_at) DESC`,
    )
    .all(workspaceId, from, to) as Array<Record<string, unknown>>;
  const outcomes = sqlite
    .prepare(
      `SELECT id, opportunity_id, track_type, source, confirmed, recorded_at, outcome_type,
              details_json, amount_cents, currency
       FROM outcomes WHERE workspace_id = ? AND recorded_at >= ? AND recorded_at <= ?
       ORDER BY recorded_at DESC`,
    )
    .all(workspaceId, from, to) as Array<Record<string, unknown>>;
  const contributions = sqlite
    .prepare(
      `SELECT id, provider, operation, decision, reason, outcome, usage_unit, estimated_units,
              actual_units, usage_provenance, cache_hit, fixture, opportunity_ids_json,
              observation_ids_json, error_message, created_at
       FROM provider_contributions WHERE workspace_id = ? AND created_at >= ? AND created_at <= ?
       ORDER BY created_at DESC`,
    )
    .all(workspaceId, from, to) as Array<Record<string, unknown>>;

  const shareable = contributions.map((row) => {
    const fixture = Number(row.fixture) === 1;
    const provenance = String(row.usage_provenance ?? "unknown");
    const completed = String(row.outcome ?? "") === "completed";
    const verified = !fixture && completed && !/fixture|mock|synthetic|unverified/i.test(provenance);
    const refs = [
      ...parseStringArray(row.observation_ids_json).map((id) => `observation:${id}`),
      ...parseStringArray(row.opportunity_ids_json).map((id) => `opportunity:${id}`),
    ].filter((ref) => artifactExists(sqlite, workspaceId, ref));
    return {
      provider: String(row.provider),
      operation: String(row.operation),
      outcome: String(row.outcome),
      evidenceStatus: (fixture ? "fixture" : verified ? "live-verified" : "unverified") as
        | "fixture"
        | "live-verified"
        | "unverified",
      verifiedArtifactRefs: fixture ? [] : refs,
      usage: {
        estimatedUnits: Number(row.estimated_units ?? 0),
        actualUnits: typeof row.actual_units === "number" ? row.actual_units : null,
        unit: String(row.usage_unit ?? "request"),
        provenance,
      },
    };
  });

  const bundle: ExportBundle = {
    localHistory: {
      workspaceId,
      range: { from, to },
      opportunities,
      outcomes,
      contributions,
    },
    shareableSummary: {
      range: { from, to },
      labels: {
        verified: "Live-verified evidence",
        fixture: "Fixture — not a live result",
        unverified: "Unverified activity",
      },
      contributions: redactForShare(shareable) as ExportBundle["shareableSummary"]["contributions"],
    },
  };
  return bundle;
}
