import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { enqueueJob } from "@/jobs/store";

export type ActivityDeliveryState = "internal" | "draft" | "sent" | "delivered";

export interface Contact {
  id: string;
  workspaceId: string;
  opportunityId: string;
  name: string;
  email: string | null;
  doNotContact: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityInput {
  workspaceId: string;
  type: string;
  text: string;
  sourceAttribution?: string;
  opportunityId?: string;
  contactId?: string | null;
  deliveryState?: ActivityDeliveryState;
  metadata?: Record<string, unknown>;
  actorSource?: string;
}

export interface ActivityView {
  id: string;
  workspaceId: string;
  opportunityId: string | null;
  contactId: string | null;
  type: string;
  text: string;
  sourceAttribution: string | null;
  deliveryState: ActivityDeliveryState;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface FollowupInput {
  workspaceId: string;
  opportunityId: string;
  contactId?: string | null;
  dueAt: string;
  timezone?: string;
  reason?: string;
}

export type FollowupStatus = "open" | "completed" | "dismissed" | "suppressed";

export interface Followup {
  id: string;
  workspaceId: string;
  opportunityId: string;
  contactId: string | null;
  contactName: string;
  contactDoNotContact: boolean;
  dueAt: string;
  timezone: string;
  reason: string;
  status: FollowupStatus;
  suppressed: boolean;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  dismissedAt: string | null;
}

export class FollowupError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 422,
  ) {
    super(message);
    this.name = "FollowupError";
  }
}

export function assertTimeZone(timezone: string): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date());
    return timezone;
  } catch {
    throw new FollowupError("INVALID_TIMEZONE", "Choose a valid IANA time zone.");
  }
}

export function assertUtcDate(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new FollowupError("INVALID_DATE", `${field} must be a date and time.`);
  }
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    throw new FollowupError("INVALID_DATE", `${field} must be a date and time.`);
  }
  return new Date(parsed).toISOString();
}

function parseJson(value: unknown): Record<string, unknown> {
  if (typeof value !== "string") return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function opportunityExists(
  sqlite: Database.Database,
  workspaceId: string,
  opportunityId: string,
): boolean {
  return Boolean(
    sqlite
      .prepare("SELECT 1 FROM opportunities WHERE id = ? AND workspace_id = ?")
      .get(opportunityId, workspaceId),
  );
}

function contactRow(
  sqlite: Database.Database,
  workspaceId: string,
  contactId: string,
): Record<string, unknown> | undefined {
  return sqlite
    .prepare("SELECT * FROM contacts WHERE id = ? AND workspace_id = ?")
    .get(contactId, workspaceId) as Record<string, unknown> | undefined;
}

export function recordActivity(sqlite: Database.Database, input: ActivityInput): string {
  if (input.opportunityId && !opportunityExists(sqlite, input.workspaceId, input.opportunityId)) {
    throw new FollowupError("OPPORTUNITY_NOT_FOUND", "That opportunity is not available.", 404);
  }
  if (input.contactId) {
    const contact = contactRow(sqlite, input.workspaceId, input.contactId);
    if (!contact || (input.opportunityId && contact.opportunity_id !== input.opportunityId)) {
      throw new FollowupError("CONTACT_NOT_FOUND", "That contact is not available for this opportunity.", 404);
    }
  }
  const id = crypto.randomUUID();
  sqlite
    .prepare(
      `INSERT INTO activities
        (id, workspace_id, type, text, source_attribution, created_at, opportunity_id, contact_id,
         delivery_state, metadata_json, actor_source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.workspaceId,
      input.type,
      input.text,
      input.sourceAttribution ?? null,
      new Date().toISOString(),
      input.opportunityId ?? null,
      input.contactId ?? null,
      input.deliveryState ?? "internal",
      JSON.stringify(input.metadata ?? {}),
      input.actorSource ?? null,
    );
  return id;
}

export function listTimeline(
  sqlite: Database.Database,
  workspaceId: string,
  opportunityId: string,
  limit = 100,
): ActivityView[] {
  if (!opportunityExists(sqlite, workspaceId, opportunityId)) {
    throw new FollowupError("OPPORTUNITY_NOT_FOUND", "That opportunity is not available.", 404);
  }
  const rows = sqlite
    .prepare(
      `SELECT * FROM activities WHERE workspace_id = ? AND opportunity_id = ?
       ORDER BY created_at DESC, rowid DESC LIMIT ?`,
    )
    .all(workspaceId, opportunityId, Math.max(1, Math.min(limit, 200))) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    opportunityId: typeof row.opportunity_id === "string" ? row.opportunity_id : null,
    contactId: typeof row.contact_id === "string" ? row.contact_id : null,
    type: String(row.type),
    text: String(row.text),
    sourceAttribution: typeof row.source_attribution === "string" ? row.source_attribution : null,
    deliveryState: (row.delivery_state as ActivityDeliveryState) ?? "internal",
    metadata: parseJson(row.metadata_json),
    createdAt: String(row.created_at),
  }));
}

export function createContact(
  sqlite: Database.Database,
  input: { workspaceId: string; opportunityId: string; name: string; email?: string | null },
): Contact {
  if (!opportunityExists(sqlite, input.workspaceId, input.opportunityId)) {
    throw new FollowupError("OPPORTUNITY_NOT_FOUND", "That opportunity is not available.", 404);
  }
  const name = input.name.trim();
  if (!name || name.length > 200) {
    throw new FollowupError("INVALID_CONTACT", "Add a contact name.");
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  sqlite
    .prepare(
      `INSERT INTO contacts (id, workspace_id, opportunity_id, name, email, do_not_contact, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
    )
    .run(id, input.workspaceId, input.opportunityId, name, input.email?.trim() || null, now, now);
  return listContacts(sqlite, input.workspaceId, input.opportunityId).find((contact) => contact.id === id)!;
}

export function listContacts(
  sqlite: Database.Database,
  workspaceId: string,
  opportunityId: string,
): Contact[] {
  return (
    sqlite
      .prepare(
        `SELECT * FROM contacts WHERE workspace_id = ? AND opportunity_id = ?
         ORDER BY name COLLATE NOCASE, id`,
      )
      .all(workspaceId, opportunityId) as Array<Record<string, unknown>>
  ).map((row) => ({
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    opportunityId: String(row.opportunity_id),
    name: String(row.name),
    email: typeof row.email === "string" ? row.email : null,
    doNotContact: Number(row.do_not_contact) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }));
}

export function setContactDoNotContact(
  sqlite: Database.Database,
  input: { workspaceId: string; contactId: string; doNotContact: boolean },
): Contact {
  const contact = contactRow(sqlite, input.workspaceId, input.contactId);
  if (!contact) throw new FollowupError("CONTACT_NOT_FOUND", "That contact is not available.", 404);
  const now = new Date().toISOString();
  sqlite.transaction(() => {
    sqlite
      .prepare("UPDATE contacts SET do_not_contact = ?, updated_at = ? WHERE id = ? AND workspace_id = ?")
      .run(input.doNotContact ? 1 : 0, now, input.contactId, input.workspaceId);
    if (input.doNotContact) {
      sqlite
        .prepare(
          `UPDATE followups SET suppressed = 1, status = CASE WHEN status = 'open' THEN 'suppressed' ELSE status END,
           updated_at = ? WHERE workspace_id = ? AND contact_id = ? AND status = 'open'`,
        )
        .run(now, input.workspaceId, input.contactId);
    }
    recordActivity(sqlite, {
      workspaceId: input.workspaceId,
      opportunityId: String(contact.opportunity_id),
      contactId: input.contactId,
      type: input.doNotContact ? "contact_suppressed" : "contact_restored",
      text: input.doNotContact
        ? "Contact marked do not contact; related outreach reminders were suppressed."
        : "Contact marked contactable again. Existing suppressed reminders remain off.",
      actorSource: "owner",
    });
  })();
  return listContacts(sqlite, input.workspaceId, String(contact.opportunity_id)).find(
    (item) => item.id === input.contactId,
  )!;
}

function enqueueFollowupDue(
  sqlite: Database.Database,
  workspaceId: string,
  followupId: string,
  dueAt: string,
): void {
  enqueueJob(sqlite, {
    workspaceId,
    kind: "followup.due",
    payload: { followupId },
    dedupeKey: `followup:${followupId}:${dueAt}`,
    availableAt: dueAt,
  });
}

export function createFollowup(sqlite: Database.Database, input: FollowupInput): Followup {
  if (!opportunityExists(sqlite, input.workspaceId, input.opportunityId)) {
    throw new FollowupError("OPPORTUNITY_NOT_FOUND", "That opportunity is not available.", 404);
  }
  const dueAt = assertUtcDate(input.dueAt, "dueAt");
  const timezone = assertTimeZone(input.timezone ?? "UTC");
  if (input.contactId) {
    const contact = contactRow(sqlite, input.workspaceId, input.contactId);
    if (!contact || contact.opportunity_id !== input.opportunityId) {
      throw new FollowupError("CONTACT_NOT_FOUND", "That contact is not available for this opportunity.", 404);
    }
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const suppressed = input.contactId
    ? Number(contactRow(sqlite, input.workspaceId, input.contactId)?.do_not_contact ?? 0) === 1
    : false;
  sqlite.transaction(() => {
    sqlite
      .prepare(
        `INSERT INTO followups
          (id, workspace_id, contact, due_at, do_not_contact, suppressed, opportunity_id, contact_id,
           timezone, reason, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.workspaceId,
        input.contactId ?? "owner",
        dueAt,
        suppressed ? 1 : 0,
        suppressed ? 1 : 0,
        input.opportunityId,
        input.contactId ?? null,
        timezone,
        input.reason?.trim().slice(0, 500) || "Follow up on this opportunity.",
        suppressed ? "suppressed" : "open",
        now,
        now,
      );
    recordActivity(sqlite, {
      workspaceId: input.workspaceId,
      opportunityId: input.opportunityId,
      contactId: input.contactId ?? null,
      type: "followup_created",
      text: `Follow-up scheduled for ${dueAt} (${timezone}): ${input.reason?.trim() || "Follow up"}.`,
      actorSource: "owner",
      metadata: { followupId: id, dueAt, timezone },
    });
  })();
  enqueueFollowupDue(sqlite, input.workspaceId, id, dueAt);
  return getFollowup(sqlite, input.workspaceId, id)!;
}

function toFollowup(row: Record<string, unknown>): Followup {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    opportunityId: String(row.opportunity_id),
    contactId: typeof row.contact_id === "string" ? row.contact_id : null,
    contactName: typeof row.contact === "string" ? row.contact : "owner",
    contactDoNotContact: Number(row.do_not_contact ?? 0) === 1 || Number(row.contact_dnc ?? 0) === 1,
    dueAt: String(row.due_at),
    timezone: String(row.timezone ?? "UTC"),
    reason: String(row.reason ?? ""),
    status: (row.status as FollowupStatus) ?? "open",
    suppressed: Number(row.suppressed ?? 0) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at ?? row.created_at),
    completedAt: typeof row.completed_at === "string" ? row.completed_at : null,
    dismissedAt: typeof row.dismissed_at === "string" ? row.dismissed_at : null,
  };
}

export function getFollowup(
  sqlite: Database.Database,
  workspaceId: string,
  id: string,
): Followup | null {
  const row = sqlite
    .prepare(
      `SELECT f.*, c.name AS contact_name, c.do_not_contact AS contact_dnc
       FROM followups f LEFT JOIN contacts c ON c.id = f.contact_id AND c.workspace_id = f.workspace_id
       WHERE f.id = ? AND f.workspace_id = ?`,
    )
    .get(id, workspaceId) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    ...toFollowup(row),
    contactName: typeof row.contact_name === "string" ? row.contact_name : String(row.contact ?? "owner"),
  };
}

export function listFollowups(
  sqlite: Database.Database,
  workspaceId: string,
  opportunityId?: string,
): Followup[] {
  const rows = (
    opportunityId
      ? sqlite
          .prepare(
            `SELECT f.*, c.name AS contact_name, c.do_not_contact AS contact_dnc
             FROM followups f LEFT JOIN contacts c ON c.id = f.contact_id AND c.workspace_id = f.workspace_id
             WHERE f.workspace_id = ? AND f.opportunity_id = ?
             ORDER BY f.due_at ASC, f.created_at DESC`,
          )
          .all(workspaceId, opportunityId)
      : sqlite
          .prepare(
            `SELECT f.*, c.name AS contact_name, c.do_not_contact AS contact_dnc
             FROM followups f LEFT JOIN contacts c ON c.id = f.contact_id AND c.workspace_id = f.workspace_id
             WHERE f.workspace_id = ? ORDER BY f.due_at ASC, f.created_at DESC`,
          )
          .all(workspaceId)
  ) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    ...toFollowup(row),
    contactName: typeof row.contact_name === "string" ? row.contact_name : String(row.contact ?? "owner"),
  }));
}

export function listDueFollowups(
  sqlite: Database.Database,
  workspaceId: string,
  nowIso: string,
): Followup[] {
  return listFollowups(sqlite, workspaceId).filter(
    (followup) =>
      followup.status === "open" &&
      !followup.suppressed &&
      !followup.contactDoNotContact &&
      new Date(followup.dueAt).getTime() <= new Date(nowIso).getTime(),
  );
}

export function updateFollowup(
  sqlite: Database.Database,
  input: {
    workspaceId: string;
    id: string;
    action: "reschedule" | "complete" | "dismiss";
    dueAt?: string;
    timezone?: string;
  },
): Followup {
  const existing = getFollowup(sqlite, input.workspaceId, input.id);
  if (!existing) throw new FollowupError("FOLLOWUP_NOT_FOUND", "That follow-up is not available.", 404);
  const now = new Date().toISOString();
  sqlite.transaction(() => {
    if (input.action === "reschedule") {
      const dueAt = assertUtcDate(input.dueAt, "dueAt");
      const timezone = assertTimeZone(input.timezone ?? existing.timezone);
      sqlite
        .prepare(
          `UPDATE followups SET due_at = ?, timezone = ?, status = CASE WHEN suppressed = 1 THEN 'suppressed' ELSE 'open' END,
           updated_at = ? WHERE id = ? AND workspace_id = ?`,
        )
        .run(dueAt, timezone, now, input.id, input.workspaceId);
      recordActivity(sqlite, {
        workspaceId: input.workspaceId,
        opportunityId: existing.opportunityId,
        contactId: existing.contactId,
        type: "followup_rescheduled",
        text: `Follow-up moved to ${dueAt} in ${timezone}.`,
        actorSource: "owner",
        metadata: { followupId: existing.id, dueAt, timezone },
      });
      return;
    }
    if (existing.contactDoNotContact) {
      sqlite
        .prepare(
          `UPDATE followups SET suppressed = 1, status = 'suppressed', updated_at = ?
           WHERE id = ? AND workspace_id = ?`,
        )
        .run(now, input.id, input.workspaceId);
      return;
    }
    if (input.action === "complete") {
      sqlite
        .prepare(
          `UPDATE followups SET status = 'completed', completed_at = ?, updated_at = ?
           WHERE id = ? AND workspace_id = ?`,
        )
        .run(now, now, input.id, input.workspaceId);
      recordActivity(sqlite, {
        workspaceId: input.workspaceId,
        opportunityId: existing.opportunityId,
        contactId: existing.contactId,
        type: "followup_completed",
        text: `Follow-up completed: ${existing.reason}`,
        actorSource: "owner",
        metadata: { followupId: existing.id },
      });
    } else {
      sqlite
        .prepare(
          `UPDATE followups SET status = 'dismissed', dismissed_at = ?, updated_at = ?
           WHERE id = ? AND workspace_id = ?`,
        )
        .run(now, now, input.id, input.workspaceId);
      recordActivity(sqlite, {
        workspaceId: input.workspaceId,
        opportunityId: existing.opportunityId,
        contactId: existing.contactId,
        type: "followup_dismissed",
        text: `Follow-up dismissed: ${existing.reason}`,
        actorSource: "owner",
        metadata: { followupId: existing.id },
      });
    }
  })();
  const updated = getFollowup(sqlite, input.workspaceId, input.id)!;
  if (input.action === "reschedule" && updated.status === "open") {
    enqueueFollowupDue(sqlite, input.workspaceId, updated.id, updated.dueAt);
  }
  return updated;
}

export function suggestFollowupTiming(
  sqlite: Database.Database,
  workspaceId: string,
  opportunityId: string,
): { dueAt: string; timezone: string; reason: string } {
  if (!opportunityExists(sqlite, workspaceId, opportunityId)) {
    throw new FollowupError("OPPORTUNITY_NOT_FOUND", "That opportunity is not available.", 404);
  }
  const opportunity = sqlite
    .prepare("SELECT deadline_at FROM opportunities WHERE id = ? AND workspace_id = ?")
    .get(opportunityId, workspaceId) as { deadline_at: string | null };
  const profile = sqlite
    .prepare("SELECT timezone FROM profiles WHERE workspace_id = ?")
    .get(workspaceId) as { timezone: string } | undefined;
  const timezone = profile?.timezone ?? "UTC";
  const interaction = sqlite
    .prepare(
      `SELECT created_at, type FROM activities
       WHERE workspace_id = ? AND opportunity_id = ?
         AND type IN ('reply', 'meeting', 'contacted', 'interaction', 'submission_confirmed')
       ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
    .get(workspaceId, opportunityId) as { created_at: string; type: string } | undefined;
  const now = Date.now();
  let dueAt = now + 3 * 24 * 60 * 60 * 1000;
  let reason = "Suggested three days after the last interaction.";
  if (interaction) {
    dueAt = new Date(interaction.created_at).getTime() + 3 * 24 * 60 * 60 * 1000;
  } else {
    reason = "No confirmed interaction yet; this is an editable default.";
  }
  if (opportunity.deadline_at) {
    const deadline = new Date(opportunity.deadline_at).getTime();
    if (Number.isFinite(deadline)) {
      const beforeDeadline = deadline - 24 * 60 * 60 * 1000;
      if (dueAt > beforeDeadline) {
        dueAt = beforeDeadline;
        reason = "Suggested one day before the known deadline.";
      }
    }
  }
  return { dueAt: new Date(Math.max(now, dueAt)).toISOString(), timezone, reason };
}
