import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { validateUrl } from "@/lib/safe-http";

export type Availability = "open" | "closed" | "unknown";

export interface OpportunitySourceInput {
  provider: string;
  trackType?: "career" | "client" | "project";
  eligibility?: unknown;
  deliverables?: string[];
  submissionRules?: string | null;
  signalKind?: "direct_request" | "inferred_need" | null;
  potentialFit?: boolean;
  contact?: unknown;
  sourceUrl: string;
  canonicalUrl?: string;
  applicationUrl?: string | null;
  externalId?: string | null;
  title: string;
  organization?: string | null;
  description?: string;
  excerpt: string;
  location?: string | null;
  workMode?: string | null;
  compensation?: unknown;
  publishedAt?: string | null;
  deadlineAt?: string | null;
  observedAt?: string;
  availability?: Availability;
  primarySource?: boolean;
  directRequest?: boolean;
}

export interface OpportunityUpsertResult {
  id: string;
  created: boolean;
  ambiguous: boolean;
}

const TRACKING_PARAMETERS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "gclid",
  "fbclid",
  "mc_cid",
  "mc_eid",
  "ref",
  "referrer",
]);

export function normalizeUrl(value: string): string | null {
  const parsed = validateUrl(value, ["https", "http"]);
  if (!parsed) return null;
  parsed.hash = "";
  const kept: Array<[string, string]> = [];
  for (const [key, item] of parsed.searchParams.entries()) {
    if (!TRACKING_PARAMETERS.has(key.toLowerCase())) kept.push([key, item]);
  }
  kept.sort(([a], [b]) => a.localeCompare(b));
  parsed.search = "";
  for (const [key, item] of kept) parsed.searchParams.append(key, item);
  if ((parsed.protocol === "https:" && parsed.port === "443") || (parsed.protocol === "http:" && parsed.port === "80")) {
    parsed.port = "";
  }
  return parsed.toString();
}

export function normalizeDate(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim() || Number.isNaN(Date.parse(value))) return null;
  return new Date(value).toISOString();
}

function normalizeText(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").toLowerCase() : "";
}

function parseObject(value: unknown): Record<string, unknown> {
  try {
    const parsed = JSON.parse(String(value ?? "")) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function upsertOpportunity(
  sqlite: Database.Database,
  workspaceId: string,
  input: OpportunitySourceInput,
): OpportunityUpsertResult {
  const sourceUrl = normalizeUrl(input.sourceUrl);
  const canonicalUrl = normalizeUrl(input.canonicalUrl ?? input.applicationUrl ?? input.sourceUrl);
  const title = input.title.trim().slice(0, 300);
  if (!sourceUrl || !canonicalUrl || !title) {
    throw new Error("A source-backed opportunity needs a title and a permitted URL.");
  }
  const applyUrl = input.applicationUrl ? normalizeUrl(input.applicationUrl) : null;
  const observedAt = normalizeDate(input.observedAt) ?? new Date().toISOString();
  const publishedAt = normalizeDate(input.publishedAt);
  const deadlineAt = normalizeDate(input.deadlineAt);
  const transaction = sqlite.transaction((): OpportunityUpsertResult => {
    let existing: { id: string } | undefined;
    if (input.externalId) {
      existing = sqlite
        .prepare(
          `SELECT id FROM opportunities WHERE workspace_id = ? AND provider = ? AND external_id = ? LIMIT 1`,
        )
        .get(workspaceId, input.provider, input.externalId) as { id: string } | undefined;
    }
    if (!existing) {
      existing = sqlite
        .prepare(`SELECT id FROM opportunities WHERE workspace_id = ? AND canonical_url = ? LIMIT 1`)
        .get(workspaceId, canonicalUrl) as { id: string } | undefined;
    }
    let ambiguous = false;
    if (!existing) {
      const normalizedTitle = normalizeText(title);
      const normalizedOrganization = normalizeText(input.organization);
      const normalizedLocation = normalizeText(input.location);
      if (normalizedOrganization) {
        const candidates = sqlite
          .prepare(
            `SELECT id, title, organization, location FROM opportunities
             WHERE workspace_id = ? AND lower(title) = ?`,
          )
          .all(workspaceId, normalizedTitle) as Array<{
          id: string;
          title: string;
          organization: string | null;
          location: string | null;
        }>;
        const strong = candidates.filter(
          (candidate) =>
            normalizeText(candidate.organization) === normalizedOrganization &&
            (normalizeText(candidate.location) === normalizedLocation || !normalizedLocation || !candidate.location),
        );
        if (strong.length === 1) existing = { id: strong[0].id };
        else if (strong.length > 1) ambiguous = true;
      }
    }

    if (existing) {
      sqlite
        .prepare(
          `UPDATE opportunities SET
             title = ?, canonical_url = ?, url = ?, source = ?, provider = ?, external_id = COALESCE(external_id, ?),
             organization = COALESCE(?, organization), description = COALESCE(NULLIF(?, ''), description),
             location = COALESCE(?, location), work_mode = COALESCE(?, work_mode),
             compensation_json = COALESCE(?, compensation_json), published_at = COALESCE(?, published_at),
             deadline_at = COALESCE(?, deadline_at), availability = ?, verified_at = NULL,
             type = ?, eligibility_json = COALESCE(?, eligibility_json),
             deliverables_json = COALESCE(?, deliverables_json), submission_rules = COALESCE(?, submission_rules),
             signal_kind = COALESCE(?, signal_kind), potential_fit = MAX(potential_fit, ?),
             contact_json = COALESCE(?, contact_json), updated_at = ?, version = version + 1
           WHERE id = ? AND workspace_id = ?`,
        )
        .run(
          title,
          canonicalUrl,
          canonicalUrl,
          input.provider,
          input.provider,
          input.externalId ?? null,
          input.organization?.trim() || null,
          input.description?.slice(0, 20_000) ?? "",
          input.location?.trim() || null,
          input.workMode?.trim() || null,
          input.compensation === undefined ? null : JSON.stringify(input.compensation),
          publishedAt,
          deadlineAt,
          input.availability ?? "unknown",
          input.trackType ?? "career",
          input.eligibility === undefined ? null : JSON.stringify(input.eligibility),
          input.deliverables === undefined ? null : JSON.stringify(input.deliverables),
          input.submissionRules ?? null,
          input.signalKind ?? null,
          input.potentialFit ? 1 : 0,
          input.contact === undefined ? null : JSON.stringify(input.contact),
          new Date().toISOString(),
          existing.id,
          workspaceId,
        );
      upsertObservation(sqlite, workspaceId, existing.id, input, sourceUrl, canonicalUrl, applyUrl, observedAt);
      return { id: existing.id, created: false, ambiguous };
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    sqlite
      .prepare(
        `INSERT INTO opportunities
          (id, workspace_id, title, url, source, status, score, explanation, created_at,
           canonical_url, external_id, provider, type, organization, description, location, work_mode,
           compensation_json, published_at, deadline_at, first_seen_at, availability, stage, updated_at, version,
           eligibility_json, deliverables_json, submission_rules, signal_kind, potential_fit, contact_json)
         VALUES (@id, @workspaceId, @title, @url, @source, 'new', NULL, NULL, @createdAt,
                 @canonicalUrl, @externalId, @provider, @type, @organization, @description, @location, @workMode,
                 @compensationJson, @publishedAt, @deadlineAt, @firstSeenAt, @availability, 'new', @updatedAt, 1,
                 @eligibilityJson, @deliverablesJson, @submissionRules, @signalKind, @potentialFit, @contactJson)`,
      )
      .run({
        id,
        workspaceId,
        title,
        url: canonicalUrl,
        source: input.provider,
        createdAt: now,
        canonicalUrl,
        externalId: input.externalId ?? null,
        provider: input.provider,
        type: input.trackType ?? "career",
        organization: input.organization?.trim() || null,
        description: input.description?.slice(0, 20_000) ?? null,
        location: input.location?.trim() || null,
        workMode: input.workMode?.trim() || null,
        compensationJson: input.compensation === undefined ? null : JSON.stringify(input.compensation),
        publishedAt,
        deadlineAt,
        firstSeenAt: observedAt,
        availability: input.availability ?? "unknown",
        updatedAt: now,
        eligibilityJson: input.eligibility === undefined ? "{}" : JSON.stringify(input.eligibility),
        deliverablesJson: input.deliverables === undefined ? "[]" : JSON.stringify(input.deliverables),
        submissionRules: input.submissionRules ?? null,
        signalKind: input.signalKind ?? null,
        potentialFit: input.potentialFit ? 1 : 0,
        contactJson: input.contact === undefined ? null : JSON.stringify(input.contact),
      });
    upsertObservation(sqlite, workspaceId, id, input, sourceUrl, canonicalUrl, applyUrl, observedAt);
    return { id, created: true, ambiguous };
  });
  return transaction.immediate();
}

function upsertObservation(
  sqlite: Database.Database,
  workspaceId: string,
  opportunityId: string,
  input: OpportunitySourceInput,
  sourceUrl: string,
  canonicalUrl: string,
  applicationUrl: string | null,
  observedAt: string,
): void {
  sqlite
    .prepare(
      `INSERT INTO source_observations
        (id, workspace_id, opportunity_id, provider, source_url, canonical_url, application_url, external_id,
         excerpt, observed_at, published_at, verification_status, primary_source, direct_request)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'observed', ?, ?)
       ON CONFLICT(opportunity_id, provider, source_url) DO UPDATE SET
         canonical_url = excluded.canonical_url, application_url = COALESCE(excluded.application_url, application_url),
         external_id = COALESCE(excluded.external_id, external_id),
         excerpt = excluded.excerpt, observed_at = excluded.observed_at,
         published_at = COALESCE(excluded.published_at, published_at),
         primary_source = MAX(primary_source, excluded.primary_source),
         direct_request = excluded.direct_request`,
    )
    .run(
      crypto.randomUUID(),
      workspaceId,
      opportunityId,
      input.provider,
      sourceUrl,
      canonicalUrl,
      applicationUrl,
      input.externalId ?? null,
      input.excerpt.slice(0, 2000),
      observedAt,
      normalizeDate(input.publishedAt),
      input.primarySource ? 1 : 0,
      input.directRequest ? 1 : 0,
    );
}

export function recordSourceVerification(
  sqlite: Database.Database,
  workspaceId: string,
  opportunityId: string,
  sourceObservationId: string,
  success: boolean,
  finalUrl?: string | null,
): boolean {
  const observation = sqlite
    .prepare(
      `SELECT id FROM source_observations WHERE id = ? AND opportunity_id = ? AND workspace_id = ?`,
    )
    .get(sourceObservationId, opportunityId, workspaceId);
  if (!observation) return false;
  const now = new Date().toISOString();
  const normalized = finalUrl ? normalizeUrl(finalUrl) : null;
  sqlite
    .prepare(
      `UPDATE source_observations SET verification_status = ?, verified_at = ?, canonical_url = COALESCE(?, canonical_url)
       WHERE id = ?`,
    )
    .run(success ? "verified" : "failed", now, normalized, sourceObservationId);
  if (!success) {
    sqlite
      .prepare(
        `UPDATE opportunities SET availability = CASE WHEN availability = 'closed' THEN 'closed' ELSE 'unknown' END,
         verified_at = NULL, updated_at = ?, version = version + 1 WHERE id = ? AND workspace_id = ?`,
      )
      .run(now, opportunityId, workspaceId);
  } else {
    sqlite
      .prepare(`UPDATE opportunities SET verified_at = ?, updated_at = ? WHERE id = ? AND workspace_id = ?`)
      .run(now, now, opportunityId, workspaceId);
  }
  return true;
}

export function updateOpportunityStage(
  sqlite: Database.Database,
  workspaceId: string,
  opportunityId: string,
  stage: "new" | "saved" | "dismissed",
  expectedVersion: number,
): { ok: true } | { ok: false; reason: "not_found" | "conflict" } {
  const existing = sqlite
    .prepare("SELECT version FROM opportunities WHERE id = ? AND workspace_id = ?")
    .get(opportunityId, workspaceId) as { version: number } | undefined;
  if (!existing) return { ok: false, reason: "not_found" };
  if (existing.version !== expectedVersion) return { ok: false, reason: "conflict" };
  sqlite
    .prepare(
      `UPDATE opportunities SET stage = ?, updated_at = ?, version = version + 1
       WHERE id = ? AND workspace_id = ? AND version = ?`,
    )
    .run(stage, new Date().toISOString(), opportunityId, workspaceId, expectedVersion);
  return { ok: true };
}

export interface OpportunityDto {
  id: string;
  type: string;
  title: string;
  url: string;
  provider: string;
  organization: string | null;
  deadlineAt: string | null;
  eligibility: unknown;
  deliverables: string[];
  submissionRules: string | null;
  signalKind: string | null;
  potentialFit: boolean;
  contact: unknown;
  description: string | null;
  location: string | null;
  workMode: string | null;
  compensation: unknown;
  publishedAt: string | null;
  firstSeenAt: string | null;
  verifiedAt: string | null;
  availability: Availability;
  stage: string;
  priority: string | null;
  classification: string | null;
  score: unknown;
  nextAction: string | null;
  version: number;
  updatedAt: string;
  observations: Array<{
    id: string;
    provider: string;
    sourceUrl: string;
    canonicalUrl: string;
    applicationUrl: string | null;
    excerpt: string;
    observedAt: string;
    verificationStatus: string;
    verifiedAt: string | null;
    primarySource: boolean;
  }>;
  assessments: unknown[];
}

type OpportunityRow = {
  id: string;
  workspace_id: string;
  type: string;
  title: string;
  url: string;
  provider: string | null;
  eligibility_json: string | null;
  deliverables_json: string | null;
  submission_rules: string | null;
  signal_kind: string | null;
  potential_fit: number;
  contact_json: string | null;
  deadline_at: string | null;
  organization: string | null;
  description: string | null;
  location: string | null;
  work_mode: string | null;
  compensation_json: string | null;
  published_at: string | null;
  first_seen_at: string | null;
  verified_at: string | null;
  availability: Availability;
  stage: string;
  priority: string | null;
  classification: string | null;
  score_json: string | null;
  next_action: string | null;
  version: number;
  updated_at: string;
};

function toOpportunity(
  sqlite: Database.Database,
  row: OpportunityRow,
  includeDetail: boolean,
): OpportunityDto {
  const observations = sqlite
    .prepare(
      `SELECT id, provider, source_url, canonical_url, application_url, excerpt, observed_at, verification_status,
              verified_at, primary_source
       FROM source_observations WHERE opportunity_id = ? ORDER BY observed_at DESC, id`,
    )
    .all(row.id) as Array<Record<string, unknown>>;
  const assessments = sqlite
    .prepare(
      `SELECT ot.track_id, ot.assessment_json, ot.score, ot.priority, ot.updated_at,
              CASE WHEN p.id IS NOT NULL THEN t.type ELSE NULL END AS track_type
       FROM opportunity_tracks ot
       LEFT JOIN tracks t ON t.id = ot.track_id
       LEFT JOIN profiles p ON p.id = t.profile_id AND p.workspace_id = ot.workspace_id
       WHERE ot.opportunity_id = ? AND ot.workspace_id = ?
       ORDER BY ot.track_id`,
    )
    .all(row.id, row.workspace_id) as Array<Record<string, unknown>>;
  return {
    id: row.id,
    type: row.type ?? "career",
    title: row.title,
    url: row.url,
    provider: row.provider ?? "source",
    organization: row.organization,
    deadlineAt: row.deadline_at,
    eligibility: parseObject(row.eligibility_json),
    deliverables: (() => {
      try {
        const parsed = JSON.parse(row.deliverables_json ?? "[]") as unknown;
        return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
      } catch {
        return [];
      }
    })(),
    submissionRules: row.submission_rules,
    signalKind: row.signal_kind,
    potentialFit: row.potential_fit === 1,
    contact: parseObject(row.contact_json),
    description: row.description,
    location: row.location,
    workMode: row.work_mode,
    compensation: parseObject(row.compensation_json),
    publishedAt: row.published_at,
    firstSeenAt: row.first_seen_at,
    verifiedAt: row.verified_at,
    availability: row.availability,
    stage: row.stage,
    priority: row.priority,
    classification: row.classification,
    score: parseObject(row.score_json),
    nextAction: row.next_action,
    version: row.version,
    updatedAt: row.updated_at,
    observations: includeDetail
      ? observations.map((item) => ({
          id: String(item.id),
          provider: String(item.provider),
          sourceUrl: String(item.source_url),
          canonicalUrl: String(item.canonical_url),
          applicationUrl: item.application_url ? String(item.application_url) : null,
          excerpt: String(item.excerpt),
          observedAt: String(item.observed_at),
          verificationStatus: String(item.verification_status),
          verifiedAt: item.verified_at ? String(item.verified_at) : null,
          primarySource: Number(item.primary_source) === 1,
        }))
      : [],
    assessments: assessments.map((item) => ({
      trackId: String(item.track_id),
      trackType: item.track_type ? String(item.track_type) : null,
      assessment: parseObject(item.assessment_json),
      score: item.score === null ? null : Number(item.score),
      priority: item.priority ? String(item.priority) : null,
      updatedAt: String(item.updated_at),
    })),
  };
}

export function getOpportunity(
  sqlite: Database.Database,
  workspaceId: string,
  opportunityId: string,
): OpportunityDto | null {
  const row = sqlite
    .prepare("SELECT * FROM opportunities WHERE id = ? AND workspace_id = ?")
    .get(opportunityId, workspaceId) as OpportunityRow | undefined;
  return row ? toOpportunity(sqlite, row, true) : null;
}

export function listOpportunities(
  sqlite: Database.Database,
  workspaceId: string,
  filters: {
    priority?: string;
    stage?: string;
    provider?: string;
    type?: string;
    location?: string;
    compensation?: string;
    minScore?: number;
    maxScore?: number;
    publishedFrom?: string;
    publishedTo?: string;
    deadlineFrom?: string;
    deadlineTo?: string;
    query?: string;
    limit?: number;
    cursor?: string;
  } = {},
): { items: OpportunityDto[]; nextCursor: string | null; total: number } {
  const clauses = ["workspace_id = ?"];
  const params: unknown[] = [workspaceId];
  if (filters.priority) {
    clauses.push("priority = ?");
    params.push(filters.priority);
  }
  if (filters.stage) {
    clauses.push("stage = ?");
    params.push(filters.stage);
  }
  if (filters.provider) {
    clauses.push("provider = ?");
    params.push(filters.provider);
  }
  if (filters.type) {
    clauses.push(
      `(type = ? OR EXISTS (
         SELECT 1 FROM opportunity_tracks ot
         JOIN tracks t ON t.id = ot.track_id
         JOIN profiles p ON p.id = t.profile_id
         WHERE ot.opportunity_id = opportunities.id
           AND ot.workspace_id = opportunities.workspace_id
           AND p.workspace_id = opportunities.workspace_id
           AND t.type = ?
       ))`,
    );
    params.push(filters.type, filters.type);
  }
  if (filters.location?.trim()) {
    clauses.push("lower(COALESCE(location, '')) LIKE ?");
    params.push(`%${filters.location.trim().toLowerCase().replace(/[%_]/g, "")}%`);
  }
  if (filters.compensation?.trim()) {
    clauses.push("lower(COALESCE(compensation_json, '')) LIKE ?");
    params.push(`%${filters.compensation.trim().toLowerCase().replace(/[%_]/g, "")}%`);
  }
  if (filters.minScore !== undefined) {
    clauses.push("score >= ?");
    params.push(filters.minScore);
  }
  if (filters.maxScore !== undefined) {
    clauses.push("score <= ?");
    params.push(filters.maxScore);
  }
  if (filters.publishedFrom) {
    clauses.push("COALESCE(published_at, first_seen_at) >= ?");
    params.push(filters.publishedFrom);
  }
  if (filters.publishedTo) {
    clauses.push("COALESCE(published_at, first_seen_at) <= ?");
    params.push(filters.publishedTo);
  }
  if (filters.deadlineFrom) {
    clauses.push("deadline_at IS NOT NULL AND deadline_at >= ?");
    params.push(filters.deadlineFrom);
  }
  if (filters.deadlineTo) {
    clauses.push("deadline_at IS NOT NULL AND deadline_at <= ?");
    params.push(filters.deadlineTo);
  }
  if (filters.query?.trim()) {
    clauses.push("(lower(title) LIKE ? OR lower(COALESCE(organization, '')) LIKE ?)");
    const term = `%${filters.query.trim().toLowerCase().replace(/[%_]/g, "")}%`;
    params.push(term, term);
  }
  const totalRow = sqlite
    .prepare(`SELECT COUNT(*) AS count FROM opportunities WHERE ${clauses.join(" AND ")}`)
    .get(...params) as { count: number };
  if (filters.cursor) {
    const decoded = decodeCursor(filters.cursor);
    if (decoded) {
      clauses.push("(updated_at < ? OR (updated_at = ? AND id < ?))");
      params.push(decoded.updatedAt, decoded.updatedAt, decoded.id);
    }
  }
  const limit = Math.max(1, Math.min(100, filters.limit ?? 30));
  const rows = sqlite
    .prepare(
      `SELECT * FROM opportunities WHERE ${clauses.join(" AND ")}
       ORDER BY updated_at DESC, id DESC LIMIT ?`,
    )
    .all(...params, limit + 1) as OpportunityRow[];
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map((row) => toOpportunity(sqlite, row, false)),
    nextCursor: hasMore && last ? encodeCursor(last) : null,
    total: Number(totalRow.count),
  };
}

function encodeCursor(row: OpportunityRow): string {
  return Buffer.from(JSON.stringify({ updatedAt: row.updated_at, id: row.id })).toString("base64url");
}

function decodeCursor(value: string): { updatedAt: string; id: string } | null {
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as {
      updatedAt?: unknown;
      id?: unknown;
    };
    return typeof parsed.updatedAt === "string" && typeof parsed.id === "string"
      ? { updatedAt: parsed.updatedAt, id: parsed.id }
      : null;
  } catch {
    return null;
  }
}
