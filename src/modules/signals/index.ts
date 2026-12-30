import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { validateUrl } from "@/lib/safe-http";

export type SignalKind = "direct_request" | "inferred_need";

export interface BusinessSignalDto {
  id: string;
  opportunityId: string;
  kind: SignalKind;
  title: string;
  excerpt: string;
  sourceUrl: string;
  observedAt: string;
  contact: unknown;
  serviceFit: string[];
  discoveryQuestion: string | null;
}

type SignalRow = {
  id: string;
  opportunity_id: string;
  kind: SignalKind;
  title: string;
  excerpt: string;
  source_url: string;
  observed_at: string;
  contact_json: string | null;
  service_fit_json: string;
  discovery_question: string | null;
};

function parseJson(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

function toDto(row: SignalRow): BusinessSignalDto {
  const fit = parseJson(row.service_fit_json);
  return {
    id: row.id,
    opportunityId: row.opportunity_id,
    kind: row.kind,
    title: row.title,
    excerpt: row.excerpt,
    sourceUrl: row.source_url,
    observedAt: row.observed_at,
    contact: parseJson(row.contact_json),
    serviceFit: Array.isArray(fit) ? fit.filter((item): item is string => typeof item === "string") : [],
    discoveryQuestion: row.discovery_question,
  };
}

export function createBusinessSignal(
  sqlite: Database.Database,
  workspaceId: string,
  input: {
    opportunityId: string;
    kind: SignalKind;
    title: string;
    excerpt: string;
    sourceUrl: string;
    observedAt?: string;
    contact?: { name?: string | null; role?: string | null; sourceUrl?: string } | null;
    serviceFit?: string[];
    discoveryQuestion?: string | null;
  },
): BusinessSignalDto {
  const opportunity = sqlite
    .prepare("SELECT id FROM opportunities WHERE id = ? AND workspace_id = ?")
    .get(input.opportunityId, workspaceId);
  if (!opportunity) throw new Error("That opportunity is not available.");
  const sourceUrl = validateUrl(input.sourceUrl, ["https", "http"]);
  if (!sourceUrl) throw new Error("A signal needs a permitted public source URL.");
  let contact: string | null = null;
  if (input.contact) {
    const contactUrl = input.contact.sourceUrl
      ? validateUrl(input.contact.sourceUrl, ["https", "http"])
      : null;
    if (contactUrl) {
      contact = JSON.stringify({
        name: input.contact.name?.trim().slice(0, 160) || null,
        role: input.contact.role?.trim().slice(0, 160) || null,
        sourceUrl: contactUrl.toString(),
      });
    }
  }
  const id = `sig_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  sqlite
    .prepare(
      `INSERT INTO business_signals
       (id, workspace_id, opportunity_id, kind, title, excerpt, source_url, observed_at, contact_json,
        service_fit_json, discovery_question, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      workspaceId,
      input.opportunityId,
      input.kind,
      input.title.trim().slice(0, 300),
      input.excerpt.trim().slice(0, 2000),
      sourceUrl.toString(),
      input.observedAt ?? now,
      contact,
      JSON.stringify((input.serviceFit ?? []).slice(0, 20)),
      input.discoveryQuestion?.trim().slice(0, 300) || null,
      now,
    );
  return {
    id,
    opportunityId: input.opportunityId,
    kind: input.kind,
    title: input.title.trim().slice(0, 300),
    excerpt: input.excerpt.trim().slice(0, 2000),
    sourceUrl: sourceUrl.toString(),
    observedAt: input.observedAt ?? now,
    contact: contact ? parseJson(contact) : null,
    serviceFit: (input.serviceFit ?? []).slice(0, 20),
    discoveryQuestion: input.discoveryQuestion?.trim().slice(0, 300) || null,
  };
}

export function listSignals(
  sqlite: Database.Database,
  workspaceId: string,
  opportunityId?: string,
): BusinessSignalDto[] {
  const rows = (
    opportunityId
      ? sqlite
          .prepare(
            `SELECT * FROM business_signals
             WHERE workspace_id = ? AND opportunity_id = ? ORDER BY observed_at DESC, id`,
          )
          .all(workspaceId, opportunityId)
      : sqlite
          .prepare(
            `SELECT * FROM business_signals
             WHERE workspace_id = ? ORDER BY observed_at DESC, id LIMIT 200`,
          )
          .all(workspaceId)
  ) as SignalRow[];
  return rows.map(toDto);
}

export function extractPublicContact(
  text: string,
  sourceUrl: string,
): { name: string; role: string | null; sourceUrl: string } | null {
  const match = text.match(
    /\bcontact(?:\s+person)?\s*[:\-–]\s*([A-Z][A-Za-z'.-]+(?:\s+[A-Z][A-Za-z'.-]+){0,3})(?:\s*[,–\-]\s*([^\n.]{2,80}))?/i,
  );
  if (!match?.[1]) return null;
  return {
    name: match[1].trim().slice(0, 160),
    role: match[2]?.trim().slice(0, 160) || null,
    sourceUrl,
  };
}

export function signalKindLabel(kind: SignalKind): string {
  return kind === "direct_request" ? "Direct published request" : "Potential fit (inferred need)";
}
