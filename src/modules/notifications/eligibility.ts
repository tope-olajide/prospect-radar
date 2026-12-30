import type Database from "better-sqlite3";
import { getNotificationSettings, type NotificationSettings } from "@/modules/notifications/settings";

export interface EligibleOpportunity {
  item: {
    id: string;
    workspaceId: string;
    opportunityId: string;
    title: string;
    trackIds: string[];
    trackTypes: string[];
    matchReasons: string[];
    source: {
      provider: string;
      url: string;
      availability: string;
      uncertainty: string;
    };
    score: number;
    createdAt: string;
  };
  settings: NotificationSettings;
}

export interface EligibilityResult {
  eligible: boolean;
  reason?:
    | "no_settings"
    | "email_unverified"
    | "no_consent"
    | "suppressed"
    | "no_selected_track"
    | "no_active_track"
    | "opportunity_unavailable"
    | "excluded"
    | "below_fit_threshold";
  candidate?: EligibleOpportunity;
}

export function isEligible(candidate: { eligible?: boolean } | null | undefined): boolean {
  return Boolean(candidate?.eligible);
}

function safeArray(value: string): unknown[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function safeObject(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function evaluateNotificationEligibility(
  sqlite: Database.Database,
  input: { workspaceId: string; opportunityId: string; now?: Date },
): EligibilityResult {
  const now = input.now ?? new Date();
  let settings: NotificationSettings;
  try {
    settings = getNotificationSettings(sqlite, input.workspaceId);
  } catch {
    return { eligible: false, reason: "no_settings" };
  }
  if (!settings.addressHash || settings.addressStatus !== "verified") {
    return { eligible: false, reason: "email_unverified" };
  }
  if (!settings.consent) return { eligible: false, reason: "no_consent" };
  if (settings.suppressed) return { eligible: false, reason: "suppressed" };
  if (settings.trackIds.length === 0) return { eligible: false, reason: "no_selected_track" };

  const opportunity = sqlite
    .prepare(
      `SELECT id, title, description, canonical_url, provider, availability, stage
       FROM opportunities WHERE id = ? AND workspace_id = ?`,
    )
    .get(input.opportunityId, input.workspaceId) as
    | {
        id: string;
        title: string;
        description: string | null;
        canonical_url: string | null;
        provider: string | null;
        availability: string | null;
        stage: string | null;
      }
    | undefined;
  if (!opportunity) return { eligible: false, reason: "opportunity_unavailable" };
  if (opportunity.availability === "closed" || opportunity.stage === "archived" || opportunity.stage === "dismissed") {
    return { eligible: false, reason: "opportunity_unavailable" };
  }
  const searchable = `${opportunity.title}\n${opportunity.description ?? ""}`.toLowerCase();
  if (settings.exclusions.some((term) => term.trim() && searchable.includes(term.trim().toLowerCase()))) {
    return { eligible: false, reason: "excluded" };
  }

  const scores = sqlite
    .prepare(
      `SELECT ot.track_id, ot.score, ot.assessment_json, t.active, t.type
       FROM opportunity_tracks ot
       JOIN tracks t ON t.id = ot.track_id
       JOIN profiles p ON p.id = t.profile_id
       WHERE ot.opportunity_id = ? AND ot.workspace_id = ? AND p.workspace_id = ?
         AND ot.track_id IN (${settings.trackIds.map(() => "?").join(",")})`,
    )
    .all(input.opportunityId, input.workspaceId, input.workspaceId, ...settings.trackIds) as {
    track_id: string;
    score: number;
    assessment_json: string;
    active: string;
    type: string;
  }[];
  const active = scores.filter((score) => score.active === "1");
  if (active.length === 0) return { eligible: false, reason: "no_active_track" };
  const matching = active.filter((score) => Number(score.score) >= settings.minFit);
  if (matching.length === 0) return { eligible: false, reason: "below_fit_threshold" };

  const matchReasons = new Set<string>();
  const uncertainties = new Set<string>();
  for (const match of matching.slice(0, 5)) {
    const assessment = safeObject(match.assessment_json);
    if (typeof assessment.explanation === "string" && assessment.explanation.trim()) {
      matchReasons.add(assessment.explanation.trim().slice(0, 240));
    }
    for (const unknown of safeArray(JSON.stringify(assessment.unknowns ?? []))) {
      if (typeof unknown === "string" && unknown.trim()) uncertainties.add(unknown.trim().slice(0, 120));
    }
    matchReasons.add(`Fit score ${Math.round(Number(match.score))}/100 against your selected criteria.`);
  }
  const source = safeObject(
    JSON.stringify({
      provider: opportunity.provider ?? "unknown",
      url: opportunity.canonical_url ?? "",
      availability: opportunity.availability ?? "unknown",
      uncertainty:
        uncertainties.size > 0
          ? [...uncertainties].slice(0, 3).join("; ")
          : "Some opportunity details remain unverified.",
    }),
  );
  return {
    eligible: true,
    candidate: {
      settings,
      item: {
        id: "",
        workspaceId: input.workspaceId,
        opportunityId: input.opportunityId,
        title: opportunity.title,
        trackIds: matching.map((match) => match.track_id),
        trackTypes: [...new Set(matching.map((match) => match.type))],
        matchReasons: [...matchReasons].slice(0, 6),
        source: {
          provider: String(source.provider ?? "unknown"),
          url: String(source.url ?? ""),
          availability: String(source.availability ?? "unknown"),
          uncertainty: String(source.uncertainty ?? ""),
        },
        score: Math.max(...matching.map((match) => Number(match.score))),
        createdAt: now.toISOString(),
      },
    },
  };
}
