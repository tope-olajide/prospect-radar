import type Database from "better-sqlite3";

export type GrowthInsightKind = "recurring_skill" | "evidence_gap" | "insufficient_data";

export interface GrowthInsight {
  kind: GrowthInsightKind;
  detail: string;
}

export interface ReportRange {
  from: string;
  to: string;
  track: string | null;
}

export interface ReportSkill {
  skill: string;
  count: number;
  sampleSize: number;
  opportunities: Array<{ id: string; title: string; url: string }>;
  evidenceGap: boolean;
  preliminary: boolean;
  weeks: Array<{ week: string; count: number }>;
}

export interface ReportOutcome {
  id: string;
  opportunityId: string;
  title: string;
  trackType: string;
  source: string;
  outcomeType: string;
  recordedAt: string;
  confirmed: boolean;
  amountCents: number | null;
  currency: string | null;
}

export interface ReportComparison {
  key: string;
  source: string;
  trackType: string;
  opportunities: number;
  qualified: number;
  confirmedOutcomes: number;
}

export interface ReportIncome {
  currency: string;
  amountCents: number;
  count: number;
}

export interface GrowthReport {
  range: ReportRange;
  labels: {
    fixture: string;
    unverified: string;
    liveVerified: string;
    empty: string;
  };
  summary: {
    observedOpportunities: number;
    requestedSkills: number;
    recurringSkills: number;
    qualified: number;
    confirmedOutcomes: number;
    wins: number;
    income: ReportIncome[];
    hasEnoughData: boolean;
  };
  skills: ReportSkill[];
  sources: ReportComparison[];
  tracks: ReportComparison[];
  outcomes: ReportOutcome[];
  insights: GrowthInsight[];
  preliminary: boolean;
}

export class ReportError extends Error {
  constructor(
    public readonly code: "INVALID_RANGE" | "INVALID_TRACK",
    message: string,
    public readonly status = 422,
  ) {
    super(message);
    this.name = "ReportError";
  }
}

function parseJson(value: unknown): unknown {
  if (typeof value !== "string" || !value) return null;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

function stringsFromRequirements(value: unknown): string[] {
  const parsed = parseJson(value);
  if (!Array.isArray(parsed)) return [];
  const result: string[] = [];
  for (const item of parsed) {
    if (typeof item === "string") {
      const text = item.replace(/^(role or engagement|published deliverable|eligibility):\s*/i, "").trim();
      if (text) result.push(text);
    } else if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      const text =
        (typeof record.skill === "string" && record.skill) ||
        (typeof record.name === "string" && record.name) ||
        (typeof record.label === "string" && record.label) ||
        (typeof record.text === "string" && record.text);
      if (text) result.push(text.trim());
    }
  }
  return result;
}

function stringsFromOpportunity(row: Record<string, unknown>): string[] {
  const combined = new Set<string>();
  for (const value of [
    row.requirements_json,
    row.deliverables_json,
  ]) {
    for (const item of stringsFromRequirements(value)) combined.add(item);
  }
  for (const value of [row.eligibility_json, row.project_details_json]) {
    const parsed = parseJson(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
    const record = parsed as Record<string, unknown>;
    for (const key of ["requirements", "skills", "mustHave", "deliverables"]) {
      for (const item of stringsFromRequirements(JSON.stringify(record[key] ?? []))) {
        combined.add(item);
      }
    }
  }
  return [...combined];
}

function skillKey(skill: string): string {
  return skill.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function normalizeDate(value: string | null, fallback: Date, endOfDay: boolean): string {
  if (!value) return fallback.toISOString();
  const time = Date.parse(value);
  if (!Number.isFinite(time)) {
    throw new ReportError("INVALID_RANGE", "Choose valid report dates.");
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
    return date.toISOString();
  }
  return new Date(time).toISOString();
}

export function resolveReportRange(input: {
  from?: string | null;
  to?: string | null;
  track?: string | null;
}, now = new Date()): ReportRange {
  const fallbackFrom = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const from = normalizeDate(input.from ?? null, fallbackFrom, false);
  const to = normalizeDate(input.to ?? null, now, true);
  if (Date.parse(from) > Date.parse(to)) {
    throw new ReportError("INVALID_RANGE", "The report start must be before the end.");
  }
  const track = input.track?.trim() || null;
  if (track && !["career", "client", "project"].includes(track)) {
    throw new ReportError("INVALID_TRACK", "Choose a valid track.");
  }
  return { from, to, track };
}

function isExcludedOutcomeType(value: string): boolean {
  return /(draft|upload|generated|document)/i.test(value);
}

function emptyReport(range: ReportRange): GrowthReport {
  return {
    range,
    labels: {
      fixture: "Fixture data — not a live result",
      unverified: "Unverified activity",
      liveVerified: "Live-verified",
      empty: "Not enough data yet",
    },
    summary: {
      observedOpportunities: 0,
      requestedSkills: 0,
      recurringSkills: 0,
      qualified: 0,
      confirmedOutcomes: 0,
      wins: 0,
      income: [],
      hasEnoughData: false,
    },
    skills: [],
    sources: [],
    tracks: [],
    outcomes: [],
    insights: [{ kind: "insufficient_data", detail: "No evidence in this date range." }],
    preliminary: true,
  };
}

export function getGrowthReport(
  sqlite: Database.Database,
  workspaceId: string,
  input: { from?: string | null; to?: string | null; track?: string | null },
): GrowthReport {
  const range = resolveReportRange(input);
  const trackClause = range.track ? " AND o.type = ?" : "";
  const opportunityRows = sqlite
    .prepare(
      `SELECT o.id, o.title, o.url, o.source, o.type, o.stage, o.requirements_json,
              o.eligibility_json, o.project_details_json, o.deliverables_json,
              o.first_seen_at, o.created_at
       FROM opportunities o
       WHERE o.workspace_id = ?
         AND COALESCE(o.first_seen_at, o.created_at) >= ?
         AND COALESCE(o.first_seen_at, o.created_at) <= ?${trackClause}
       ORDER BY COALESCE(o.first_seen_at, o.created_at) DESC`,
    )
    .all(
      workspaceId,
      range.from,
      range.to,
      ...(range.track ? [range.track] : []),
    ) as Array<Record<string, unknown>>;

  const outcomeRows = sqlite
    .prepare(
      `SELECT o.id, o.opportunity_id, o.track_type, o.source, o.confirmed, o.recorded_at,
              o.outcome_type, o.details_json, o.amount_cents, o.currency, op.title
       FROM outcomes o
       LEFT JOIN opportunities op ON op.id = o.opportunity_id AND op.workspace_id = o.workspace_id
       WHERE o.workspace_id = ? AND o.recorded_at >= ? AND o.recorded_at <= ?`,
    )
    .all(workspaceId, range.from, range.to) as Array<Record<string, unknown>>;

  const outcomes: ReportOutcome[] = outcomeRows
    .filter((row) => Number(row.confirmed) === 1)
    .filter((row) => !isExcludedOutcomeType(String(row.outcome_type ?? "confirmed")))
    .filter((row) => !range.track || String(row.track_type) === range.track)
    .map((row) => ({
      id: String(row.id),
      opportunityId: String(row.opportunity_id),
      title: typeof row.title === "string" ? row.title : "Untitled opportunity",
      trackType: String(row.track_type),
      source: String(row.source),
      outcomeType: String(row.outcome_type ?? "confirmed"),
      recordedAt: String(row.recorded_at),
      confirmed: Number(row.confirmed) === 1,
      amountCents:
        typeof row.amount_cents === "number" && Number.isInteger(row.amount_cents)
          ? row.amount_cents
          : null,
      currency: typeof row.currency === "string" && row.currency ? row.currency : null,
    }));

  const confirmedRows = outcomes.filter((outcome) => !/qualified|qualification|prospect/i.test(outcome.outcomeType));
  const qualified = outcomeRows
    .filter((row) => Number(row.confirmed) === 1)
    .filter((row) => /qualified|qualification/i.test(String(row.outcome_type ?? "")))
    .filter((row) => !range.track || String(row.track_type) === range.track)
    .length;

  const profileSkills = new Set(
    (
      sqlite
        .prepare(
          `SELECT f.key FROM profile_facts f
           JOIN profiles p ON p.id = f.profile_id
           WHERE p.workspace_id = ? AND f.type = 'skill' AND f.status = 'confirmed'`,
        )
        .all(workspaceId) as Array<{ key: string }>
    ).map((row) => skillKey(row.key)),
  );

  const skillMap = new Map<
    string,
    {
      label: string;
      opportunities: Map<string, { id: string; title: string; url: string }>;
      weeks: Map<string, number>;
    }
  >();
  const sourceMap = new Map<string, ReportComparison>();

  for (const row of opportunityRows) {
    const trackType = String(row.type ?? "career");
    const source = String(row.source ?? "unknown");
    const comparisonKey = `${source}|${trackType}`;
    const comparison = sourceMap.get(comparisonKey) ?? {
      key: comparisonKey,
      source,
      trackType,
      opportunities: 0,
      qualified: 0,
      confirmedOutcomes: 0,
    };
    comparison.opportunities += 1;
    sourceMap.set(comparisonKey, comparison);
    for (const requirement of stringsFromOpportunity(row)) {
      const key = skillKey(requirement);
      if (!key) continue;
      const existing = skillMap.get(key) ?? {
        label: requirement,
        opportunities: new Map<string, { id: string; title: string; url: string }>(),
        weeks: new Map<string, number>(),
      };
      existing.opportunities.set(String(row.id), {
        id: String(row.id),
        title: String(row.title),
        url: String(row.url),
      });
      const seenAt = new Date(String(row.first_seen_at ?? row.created_at));
      const week = new Date(Date.UTC(seenAt.getUTCFullYear(), seenAt.getUTCMonth(), seenAt.getUTCDate() - seenAt.getUTCDay()))
        .toISOString()
        .slice(0, 10);
      existing.weeks.set(week, (existing.weeks.get(week) ?? 0) + 1);
      skillMap.set(key, existing);
    }
  }

  for (const outcome of outcomes) {
    const comparisonKey = `${outcome.source}|${outcome.trackType}`;
    const comparison = sourceMap.get(comparisonKey) ?? {
      key: comparisonKey,
      source: outcome.source,
      trackType: outcome.trackType,
      opportunities: 0,
      qualified: 0,
      confirmedOutcomes: 0,
    };
    if (/qualified|qualification/i.test(outcome.outcomeType)) comparison.qualified += 1;
    else comparison.confirmedOutcomes += 1;
    sourceMap.set(comparisonKey, comparison);
  }

  const skills: ReportSkill[] = [...skillMap.values()]
    .filter((item) => item.opportunities.size >= 2)
    .map((item) => {
      const key = skillKey(item.label);
      return {
        skill: item.label,
        count: item.opportunities.size,
        sampleSize: opportunityRows.length,
        opportunities: [...item.opportunities.values()],
        evidenceGap: !profileSkills.has(key),
        preliminary: item.opportunities.size < 3,
        weeks: [...item.weeks.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([week, count]) => ({ week, count })),
      };
    })
    .sort((a, b) => b.count - a.count || a.skill.localeCompare(b.skill));

  const incomeMap = new Map<string, ReportIncome>();
  for (const outcome of confirmedRows) {
    if (outcome.amountCents === null || !outcome.currency) continue;
    const income = incomeMap.get(outcome.currency) ?? {
      currency: outcome.currency,
      amountCents: 0,
      count: 0,
    };
    income.amountCents += outcome.amountCents;
    income.count += 1;
    incomeMap.set(outcome.currency, income);
  }

  const insights: GrowthInsight[] = [];
  if (opportunityRows.length === 0 && confirmedRows.length === 0) {
    insights.push({ kind: "insufficient_data", detail: "No observed opportunities or confirmed outcomes in this range." });
  }
  for (const skill of skills) {
    if (skill.evidenceGap) {
      insights.push({
        kind: "evidence_gap",
        detail: `${skill.skill} appears in ${skill.count} observed opportunities but has no confirmed profile evidence.`,
      });
    }
  }
  if (skills.length === 0 && opportunityRows.length > 0 && opportunityRows.length < 3) {
    insights.push({
      kind: "insufficient_data",
      detail: "The sample is too small to identify a recurring request.",
    });
  }

  const report: GrowthReport = {
    range,
    labels: {
      fixture: "Fixture data — not a live result",
      unverified: "Unverified activity",
      liveVerified: "Live-verified",
      empty: "Not enough data yet",
    },
    summary: {
      observedOpportunities: opportunityRows.length,
      requestedSkills: [...skillMap.values()].length,
      recurringSkills: skills.length,
      qualified,
      confirmedOutcomes: confirmedRows.length,
      wins: confirmedRows.length,
      income: [...incomeMap.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
      hasEnoughData: opportunityRows.length > 0 || outcomes.length > 0,
    },
    skills,
    sources: [...sourceMap.values()].sort(
      (a, b) => b.confirmedOutcomes - a.confirmedOutcomes || b.opportunities - a.opportunities,
    ),
    tracks: buildTracks([...sourceMap.values()]),
    outcomes,
    insights,
    preliminary: opportunityRows.length < 3 || confirmedRows.length < 1,
  };
  if (!report.summary.hasEnoughData) return emptyReport(range);
  return report;
}

function buildTracks(rows: ReportComparison[]): ReportComparison[] {
  const map = new Map<string, ReportComparison>();
  for (const row of rows) {
    const current = map.get(row.trackType) ?? {
      key: row.trackType,
      source: "all",
      trackType: row.trackType,
      opportunities: 0,
      qualified: 0,
      confirmedOutcomes: 0,
    };
    current.opportunities += row.opportunities;
    current.qualified += row.qualified;
    current.confirmedOutcomes += row.confirmedOutcomes;
    map.set(row.trackType, current);
  }
  return [...map.values()].sort(
    (a, b) => b.confirmedOutcomes - a.confirmedOutcomes || b.opportunities - a.opportunities,
  );
}

export function summarizeConfirmedOutcomes(
  rows: Array<{ track_type: string; source: string }>,
): Array<{ trackType: string; source: string; count: number }> {
  const map = new Map<string, { trackType: string; source: string; count: number }>();
  for (const row of rows) {
    const key = `${row.track_type}|${row.source}`;
    const current = map.get(key) ?? { trackType: row.track_type, source: row.source, count: 0 };
    current.count += 1;
    map.set(key, current);
  }
  return [...map.values()];
}

export function computeGrowthInsights(
  profileFacts: Array<{ type: string; key: string }>,
  confirmedOutcomes: number,
): GrowthInsight[] {
  if (confirmedOutcomes === 0) {
    return [{ kind: "insufficient_data", detail: "No confirmed outcomes yet." }];
  }
  const skills = profileFacts.filter((fact) => fact.type === "skill").map((fact) => fact.key);
  if (skills.length > 0) {
    return [{ kind: "recurring_skill", detail: `Confirmed skills: ${skills.join(", ")}` }];
  }
  return [{ kind: "insufficient_data", detail: "No confirmed skills found." }];
}
