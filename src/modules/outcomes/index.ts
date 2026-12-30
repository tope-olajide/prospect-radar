import crypto from "node:crypto";
import type Database from "better-sqlite3";

export interface OutcomeInput {
  workspaceId: string;
  opportunityId: string;
  outcomeType: "confirmed" | "qualified" | "won";
  details?: string;
  amountCents?: number | null;
  currency?: string | null;
}

export class OutcomeError extends Error {
  constructor(
    public readonly code: "OPPORTUNITY_NOT_FOUND" | "INVALID_AMOUNT" | "INVALID_CURRENCY",
    message: string,
    public readonly status = 422,
  ) {
    super(message);
    this.name = "OutcomeError";
  }
}

export function recordOutcome(sqlite: Database.Database, input: OutcomeInput): { id: string } {
  const opportunity = sqlite
    .prepare("SELECT id, type, source FROM opportunities WHERE id = ? AND workspace_id = ?")
    .get(input.opportunityId, input.workspaceId) as { id: string; type: string; source: string } | undefined;
  if (!opportunity) {
    throw new OutcomeError("OPPORTUNITY_NOT_FOUND", "That opportunity is not in this workspace.", 404);
  }
  if (input.amountCents !== undefined && input.amountCents !== null) {
    if (!Number.isInteger(input.amountCents) || input.amountCents < 0) {
      throw new OutcomeError("INVALID_AMOUNT", "Enter an amount in the smallest currency unit.");
    }
  }
  if (input.currency && !/^[A-Z]{3}$/.test(input.currency)) {
    throw new OutcomeError("INVALID_CURRENCY", "Choose a three-letter currency code.");
  }
  if (input.amountCents != null && !input.currency) {
    throw new OutcomeError("INVALID_CURRENCY", "Add a currency for recorded income.");
  }
  const id = crypto.randomUUID();
  sqlite
    .prepare(
      `INSERT INTO outcomes
       (id, workspace_id, opportunity_id, track_type, source, confirmed, recorded_at,
        outcome_type, details_json, amount_cents, currency)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.workspaceId,
      input.opportunityId,
      opportunity.type,
      opportunity.source,
      new Date().toISOString(),
      input.outcomeType,
      JSON.stringify({ note: input.details?.trim() || null, actor: "owner_confirmed" }),
      input.amountCents ?? null,
      input.currency ?? null,
    );
  return { id };
}

export function listOutcomes(
  sqlite: Database.Database,
  workspaceId: string,
  limit = 50,
): Array<Record<string, unknown>> {
  return sqlite
    .prepare(
      `SELECT o.id, o.opportunity_id, o.track_type, o.source, o.outcome_type,
              o.recorded_at, o.amount_cents, o.currency, op.title
       FROM outcomes o
       LEFT JOIN opportunities op ON op.id = o.opportunity_id AND op.workspace_id = o.workspace_id
       WHERE o.workspace_id = ? AND o.confirmed = 1
         AND o.outcome_type NOT LIKE '%draft%'
       ORDER BY o.recorded_at DESC LIMIT ?`,
    )
    .all(workspaceId, Math.max(1, Math.min(200, limit))) as Array<Record<string, unknown>>;
}
