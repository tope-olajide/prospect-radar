import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { recordActivity } from "@/modules/followups";

export type TrackType = "career" | "client" | "project";

export const TRACK_STAGES: Record<TrackType, readonly string[]> = {
  career: [
    "discovered",
    "shortlisted",
    "preparing",
    "ready_for_review",
    "applied",
    "interviewing",
    "offer",
    "accepted",
    "rejected",
    "withdrawn",
  ],
  client: [
    "potential_fit",
    "researched",
    "qualified",
    "drafting_outreach",
    "ready_for_approval",
    "contacted",
    "replied",
    "discovery_meeting",
    "proposal",
    "negotiation",
    "won",
    "lost",
    "nurture",
  ],
  project: [
    "discovered",
    "qualified",
    "bid_preparation",
    "ready_for_review",
    "submitted",
    "shortlisted",
    "awarded",
    "declined",
    "withdrawn",
  ],
};

// Applied, contacted, and submitted are not blocked: they are allowed by the
// explicit transition graph and require a confirmation time and source.
// The initial stage is the only blanket block because it may only be created,
// never re-entered from a later stage.
const BLOCKED_TRANSITIONS: Record<TrackType, readonly string[]> = {
  career: ["discovered"],
  client: ["potential_fit"],
  project: ["discovered"],
};

const TRANSITIONS: Record<TrackType, Record<string, readonly string[]>> = {
  career: {
    discovered: ["shortlisted", "withdrawn"],
    shortlisted: ["preparing", "withdrawn"],
    preparing: ["ready_for_review", "withdrawn"],
    ready_for_review: ["applied", "preparing", "withdrawn"],
    applied: ["interviewing", "rejected", "withdrawn"],
    interviewing: ["offer", "rejected", "withdrawn"],
    offer: ["accepted", "rejected", "withdrawn"],
    accepted: [],
    rejected: [],
    withdrawn: [],
  },
  client: {
    potential_fit: ["researched", "nurture", "lost"],
    researched: ["qualified", "nurture", "lost"],
    qualified: ["drafting_outreach", "nurture", "lost"],
    drafting_outreach: ["ready_for_approval", "nurture", "lost"],
    ready_for_approval: ["contacted", "drafting_outreach", "nurture", "lost"],
    contacted: ["replied", "nurture", "lost"],
    replied: ["discovery_meeting", "nurture", "lost"],
    discovery_meeting: ["proposal", "nurture", "lost"],
    proposal: ["negotiation", "won", "lost", "nurture"],
    negotiation: ["won", "lost", "nurture"],
    won: [],
    lost: ["nurture"],
    nurture: ["researched", "qualified", "lost"],
  },
  project: {
    discovered: ["qualified", "declined", "withdrawn"],
    qualified: ["bid_preparation", "declined", "withdrawn"],
    bid_preparation: ["ready_for_review", "declined", "withdrawn"],
    ready_for_review: ["submitted", "bid_preparation", "declined", "withdrawn"],
    submitted: ["shortlisted", "declined", "withdrawn"],
    shortlisted: ["awarded", "declined", "withdrawn"],
    awarded: [],
    declined: [],
    withdrawn: [],
  },
};

export interface StageConfirmation {
  confirmedAt: string;
  source: string;
}

export interface PipelineView {
  id: string;
  workspaceId: string;
  opportunityId: string;
  opportunityTitle: string;
  trackType: TrackType;
  stage: string;
  version: number;
  updatedAt: string;
  createdAt: string;
  deadlineAt: string | null;
}

export interface BoardColumn {
  stage: string;
  opportunities: PipelineView[];
}

export class PipelineError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 422,
  ) {
    super(message);
    this.name = "PipelineError";
  }
}

function assertTrack(trackType: string): asserts trackType is TrackType {
  if (!(trackType in TRACK_STAGES)) {
    throw new PipelineError("INVALID_TRACK", "Choose the Career, Client, or Project pipeline.");
  }
}

export function requiresConfirmation(trackType: TrackType, stage: string): boolean {
  return stage === "applied" || stage === "contacted" || stage === "submitted";
}

function initialStage(trackType: TrackType): string {
  return TRACK_STAGES[trackType][0];
}

function assertTransition(trackType: TrackType, from: string, to: string): void {
  if (!TRACK_STAGES[trackType].includes(from)) {
    throw new PipelineError("INVALID_STAGE", "The current stage is not valid for this track.");
  }
  if (!TRACK_STAGES[trackType].includes(to)) {
    throw new PipelineError("INVALID_STAGE", "That stage is not valid for this track.");
  }
  if (from === to) throw new PipelineError("SAME_STAGE", "The opportunity is already in that stage.");
  if (BLOCKED_TRANSITIONS[trackType].includes(to)) {
    throw new PipelineError("BLOCKED_TRANSITION", "That stage is blocked for this track.");
  }
  if (!TRANSITIONS[trackType][from]?.includes(to)) {
    throw new PipelineError(
      "INVALID_TRANSITION",
      `An opportunity cannot move from ${from} to ${to} in the ${trackType} pipeline.`,
    );
  }
}

export function allowedNextStages(trackType: TrackType, stage: string): string[] {
  return [...(TRANSITIONS[trackType][stage] ?? [])];
}

function opportunity(
  sqlite: Database.Database,
  workspaceId: string,
  opportunityId: string,
): { id: string; title: string; type: TrackType } {
  const row = sqlite
    .prepare("SELECT id, title, type FROM opportunities WHERE id = ? AND workspace_id = ?")
    .get(opportunityId, workspaceId) as { id: string; title: string; type: string } | undefined;
  if (!row) throw new PipelineError("OPPORTUNITY_NOT_FOUND", "That opportunity is not available.", 404);
  assertTrack(row.type);
  return {
    id: row.id,
    title: row.title,
    type: row.type,
  };
}

function toView(row: Record<string, unknown>): PipelineView {
  const trackType = String(row.track_type) as TrackType;
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    opportunityId: String(row.opportunity_id),
    opportunityTitle: String(row.title ?? row.opportunity_title ?? "Untitled opportunity"),
    trackType,
    stage: String(row.stage),
    version: Number(row.version ?? 1),
    updatedAt: String(row.updated_at),
    createdAt: String(row.created_at ?? row.updated_at),
    deadlineAt: typeof row.deadline_at === "string" ? row.deadline_at : null,
  };
}

export function ensurePipeline(
  sqlite: Database.Database,
  workspaceId: string,
  opportunityId: string,
): PipelineView {
  const opportunityRecord = opportunity(sqlite, workspaceId, opportunityId);
  const existing = sqlite
    .prepare(
      `SELECT p.*, o.title, o.deadline_at FROM pipelines p JOIN opportunities o ON o.id = p.opportunity_id AND o.workspace_id = p.workspace_id
       WHERE p.workspace_id = ? AND p.opportunity_id = ? AND p.track_type = ?`,
    )
    .get(workspaceId, opportunityId, opportunityRecord.type) as Record<string, unknown> | undefined;
  if (existing) return toView(existing);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const stage = initialStage(opportunityRecord.type);
  sqlite
    .prepare(
      `INSERT OR IGNORE INTO pipelines
        (id, workspace_id, track_type, stage, status, updated_at, opportunity_id, version, created_at)
       VALUES (?, ?, ?, ?, 'active', ?, ?, 1, ?)`,
    )
    .run(id, workspaceId, opportunityRecord.type, stage, now, opportunityId, now);
  const row = sqlite
    .prepare(
      `SELECT p.*, o.title, o.deadline_at FROM pipelines p JOIN opportunities o ON o.id = p.opportunity_id AND o.workspace_id = p.workspace_id
       WHERE p.workspace_id = ? AND p.opportunity_id = ? AND p.track_type = ?`,
    )
    .get(workspaceId, opportunityId, opportunityRecord.type) as Record<string, unknown>;
  return toView(row);
}

export function getPipelineBoard(
  sqlite: Database.Database,
  workspaceId: string,
  trackType: string,
): BoardColumn[] {
  assertTrack(trackType);
  const rows = sqlite
    .prepare(
      `SELECT id FROM opportunities WHERE workspace_id = ? AND type = ?
       ORDER BY COALESCE(deadline_at, '9999-12-31') ASC, updated_at DESC`,
    )
    .all(workspaceId, trackType) as Array<{ id: string }>;
  const opportunities = rows.map((row) => ensurePipeline(sqlite, workspaceId, row.id));
  return TRACK_STAGES[trackType].map((stage) => ({
    stage,
    opportunities: opportunities.filter((item) => item.stage === stage),
  }));
}

export function getPipeline(
  sqlite: Database.Database,
  workspaceId: string,
  pipelineId: string,
): PipelineView | null {
  const row = sqlite
    .prepare(
      `SELECT p.*, o.title, o.deadline_at FROM pipelines p JOIN opportunities o ON o.id = p.opportunity_id AND o.workspace_id = p.workspace_id
       WHERE p.id = ? AND p.workspace_id = ?`,
    )
    .get(pipelineId, workspaceId) as Record<string, unknown> | undefined;
  return row ? toView(row) : null;
}

export function transitionStage(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    opportunityId: string;
    trackType: TrackType;
    expectedVersion: number;
    toStage: string;
    confirmation?: StageConfirmation | null;
  },
): PipelineView {
  assertTrack(input.trackType);
  const opportunityRecord = opportunity(sqlite, input.workspaceId, input.opportunityId);
  if (opportunityRecord.type !== input.trackType) {
    throw new PipelineError("TRACK_MISMATCH", "That opportunity belongs to a different track.", 422);
  }
  const pipeline = ensurePipeline(sqlite, input.workspaceId, input.opportunityId);
  if (pipeline.version !== input.expectedVersion) {
    throw new PipelineError(
      "PIPELINE_CONFLICT",
      "This opportunity moved in another tab. Reload the board before trying again.",
      409,
    );
  }
  assertTransition(input.trackType, pipeline.stage, input.toStage);
  const needsConfirmation = requiresConfirmation(input.trackType, input.toStage);
  let confirmedAt: string | null = null;
  let source: string | null = null;
  if (needsConfirmation) {
    const confirmation = input.confirmation;
    if (!confirmation || !confirmation.source?.trim() || !confirmation.confirmedAt) {
      throw new PipelineError(
        "CONFIRMATION_REQUIRED",
        "Record when and how this applied, contacted, or submitted update was confirmed before moving the opportunity.",
        422,
      );
    }
    const parsed = Date.parse(confirmation.confirmedAt);
    if (!Number.isFinite(parsed) || parsed > Date.now() + 5 * 60_000) {
      throw new PipelineError("INVALID_CONFIRMATION_TIME", "Confirm the actual time in the past or present.");
    }
    confirmedAt = new Date(parsed).toISOString();
    source = confirmation.source.trim().slice(0, 300);
  }
  const now = new Date().toISOString();
  const updated = sqlite.transaction(() => {
    const result = sqlite
      .prepare(
        `UPDATE pipelines SET stage = ?, version = version + 1, updated_at = ?
         WHERE id = ? AND workspace_id = ? AND opportunity_id = ? AND version = ?`,
      )
      .run(input.toStage, now, pipeline.id, input.workspaceId, input.opportunityId, input.expectedVersion);
    if (result.changes !== 1) {
      throw new PipelineError("PIPELINE_CONFLICT", "This opportunity moved before the change was saved.", 409);
    }
    if (needsConfirmation && confirmedAt && source) {
      sqlite
        .prepare(
          `INSERT INTO stage_confirmations
            (id, workspace_id, pipeline_id, opportunity_id, track_type, stage, confirmed_at, source, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          crypto.randomUUID(),
          input.workspaceId,
          pipeline.id,
          input.opportunityId,
          input.trackType,
          input.toStage,
          confirmedAt,
          source,
          now,
        );
    }
    recordActivity(sqlite, {
      workspaceId: input.workspaceId,
      opportunityId: input.opportunityId,
      type: "stage_changed",
      text: `Stage changed from ${pipeline.stage} to ${input.toStage} in the ${input.trackType} pipeline.`,
      sourceAttribution: source ?? "owner",
      deliveryState: "internal",
      actorSource: source ? "confirmation" : "owner",
      metadata: {
        pipelineId: pipeline.id,
        from: pipeline.stage,
        to: input.toStage,
        confirmedAt,
      },
    });
    return getPipeline(sqlite, input.workspaceId, pipeline.id)!;
  })();
  return updated;
}
