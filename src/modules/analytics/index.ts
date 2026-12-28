export interface GrowthInsight {
  kind: "recurring_skill" | "evidence_gap" | "insufficient_data";
  detail: string;
}

export function computeGrowthInsights(profileFacts: Array<{ type: string; key: string }>, confirmedOutcomes: number): GrowthInsight[] {
  if (confirmedOutcomes === 0) {
    return [{ kind: "insufficient_data", detail: "No confirmed outcomes yet" }];
  }
  const skills = profileFacts.filter((f) => f.type === "skill").map((f) => f.key);
  if (skills.length > 0) {
    return [{ kind: "recurring_skill", detail: `Recurring skills: ${skills.join(", ")}` }];
  }
  return [{ kind: "insufficient_data", detail: "No recurring skills identified" }];
}

export interface ReportRow {
  trackType: string;
  source: string;
  count: number;
}

export function summarizeConfirmedOutcomes(rows: Array<{ track_type: string; source: string }>): ReportRow[] {
  const map = new Map<string, ReportRow>();
  for (const row of rows) {
    const key = `${row.track_type}|${row.source}`;
    const existing = map.get(key) ?? { trackType: row.track_type, source: row.source, count: 0 };
    existing.count += 1;
    map.set(key, existing);
  }
  return [...map.values()];
}
