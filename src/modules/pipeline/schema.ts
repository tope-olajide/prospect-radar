export const PIPELINE_TRACK_TYPES = ["career", "client", "project"] as const;
export type PipelineTrackType = (typeof PIPELINE_TRACK_TYPES)[number];

/**
 * The stages are deliberately different for each kind of opportunity. A job is
 * applied for; a client is contacted and negotiated with; a project moves from
 * a proposal to a contract. Keeping those vocabularies separate stops the board
 * from pretending every pursuit is the same process.
 */
export const PIPELINE_STAGES: Record<PipelineTrackType, readonly string[]> = {
  career: [
    "saved",
    "researching",
    "preparing",
    "applied",
    "interviewing",
    "offer",
    "won",
    "lost",
    "withdrawn",
  ],
  client: [
    "saved",
    "researching",
    "contacted",
    "discussion",
    "proposal",
    "negotiation",
    "won",
    "lost",
    "withdrawn",
  ],
  project: [
    "saved",
    "researching",
    "proposal",
    "negotiation",
    "won",
    "lost",
    "withdrawn",
  ],
};

export const PIPELINE_STAGE_LABELS: Record<string, string> = {
  saved: "Saved",
  researching: "Researching",
  preparing: "Preparing",
  applied: "Applied",
  interviewing: "Interviewing",
  offer: "Offer",
  contacted: "Contacted",
  discussion: "In discussion",
  proposal: "Proposal",
  negotiation: "Negotiation",
  won: "Won",
  lost: "Lost",
  withdrawn: "Withdrawn",
};

export const PIPELINE_CLOSED_STAGES = new Set(["won", "lost", "withdrawn"]);

export type PipelineRecord = {
  id: string;
  opportunityId: string;
  title: string;
  organization: string | null;
  url: string;
  trackType: PipelineTrackType;
  stage: string;
  notes: string;
  nextAction: string | null;
  nextActionDueAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type PipelineStageEvent = {
  id: string;
  fromStage: string | null;
  toStage: string;
  note: string | null;
  createdAt: string;
};

export function isPipelineTrackType(value: string): value is PipelineTrackType {
  return (PIPELINE_TRACK_TYPES as readonly string[]).includes(value);
}

export function isPipelineStage(track: PipelineTrackType, stage: string): boolean {
  return PIPELINE_STAGES[track].includes(stage);
}

/** Map discovery opportunity types to the three customer pursuit workflows. */
export function pipelineTrackForOpportunityType(
  type: string | null | undefined,
): PipelineTrackType | null {
  if (!type) return null;
  if (type === "career" || type === "job" || type === "employment") return "career";
  if (type === "client" || type === "client_acquisition") return "client";
  if (type === "project") return "project";
  return null;
}
