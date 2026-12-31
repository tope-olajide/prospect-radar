export type OpportunityTrack = "career" | "client" | "project";

export type OpportunityAssessment = {
  trackId: string;
  trackType: string | null;
  score: number | null;
  priority: string | null;
  assessment: {
    score?: number;
    coverage?: number;
    priority?: string;
    explanation?: string;
    dimensions?: Array<{
      name: string;
      score: number | null;
      weight: number;
      explanation: string;
      mandatoryStatus?: string | null;
    }>;
    unknowns?: string[];
    nextAction?: string | null;
  };
};

export type Opportunity = {
  id: string;
  title: string;
  url: string;
  provider: string;
  organization: string | null;
  description: string | null;
  location: string | null;
  workMode: string | null;
  availability: string;
  stage: string;
  priority: string | null;
  score: Record<string, unknown> | null;
  nextAction: string | null;
  publishedAt: string | null;
  firstSeenAt: string;
  verifiedAt: string | null;
  version: number;
  deadlineAt: string | null;
  eligibility: unknown;
  deliverables: string[];
  submissionRules: string | null;
  observations: Array<{
    id: string;
    provider: string;
    sourceUrl: string;
    applicationUrl: string | null;
    excerpt: string;
    observedAt: string;
    verificationStatus: string;
  }>;
  assessments: OpportunityAssessment[];
};

export type OpportunityTrackType = OpportunityTrack | null;

export function inferTrack(item: Pick<Opportunity, "assessments">): OpportunityTrackType {
  const assessment = item.assessments[0];
  if (!assessment?.trackType) return null;
  return assessment.trackType === "career" ||
    assessment.trackType === "client" ||
    assessment.trackType === "project"
    ? assessment.trackType
    : null;
}

export function trackLabel(track: OpportunityTrackType): string {
  if (track === "client") return "Client Acquisition";
  if (track === "project") return "Project Discovery";
  if (track === "career") return "Career";
  return "Unclassified";
}

export function trackTone(track: OpportunityTrackType): "violet" | "cyan" | "amber" | "neutral" {
  if (track === "client") return "violet";
  if (track === "project") return "amber";
  if (track === "career") return "cyan";
  return "neutral";
}

export function stageLabel(stage: string): string {
  if (stage === "saved") return "Saved";
  if (stage === "dismissed") return "Dismissed";
  return "New";
}

export function priorityTone(priority: string | null): "cyan" | "amber" | "rose" | "neutral" {
  if (priority === "High") return "cyan";
  if (priority === "Review") return "amber";
  if (priority === "Disqualified") return "rose";
  return "neutral";
}

export function viewFor(item: Opportunity, track?: OpportunityTrack | null) {
  const assessment = track
    ? item.assessments.find((entry) => entry.trackType === track)
    : item.assessments[0];
  const score = assessment
    ? typeof assessment.assessment.score === "number"
      ? assessment.assessment.score
      : assessment.score
    : typeof item.score?.score === "number"
      ? item.score.score
      : null;
  const coverage = assessment
    ? typeof assessment.assessment.coverage === "number"
      ? assessment.assessment.coverage
      : null
    : typeof item.score?.coverage === "number"
      ? item.score.coverage
      : null;
  return {
    score,
    coverage,
    priority: assessment?.assessment.priority ?? assessment?.priority ?? item.priority,
    explanation: assessment?.assessment.explanation ?? null,
    nextAction: assessment?.assessment.nextAction ?? item.nextAction,
  };
}

/** Returns an honest whole-number percent for APIs that store 0–1 or 0–100. */
export function coveragePercent(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value <= 1 ? value * 100 : value)));
}

export function scoreValue(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return String(Math.round(value <= 1 ? value * 100 : value));
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function sourceHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Original source";
  }
}
