import type Database from "better-sqlite3";
import { listDueFollowups, recordActivity } from "@/modules/followups";
import type { FlyAutomationClient } from "@/integrations/fly/automations";

export interface ScheduleInput {
  id?: string;
  workspaceId: string;
  kind?: "due_work";
  cron: string;
  timezone?: string;
  enabled: boolean;
  revision?: number;
}

export interface ScheduleRecord {
  id: string;
  workspaceId: string;
  kind: "due_work";
  cron: string;
  timezone: string;
  enabled: boolean;
  revision: number;
  automationId: string | null;
  platformStatus: string;
  lastError: string | null;
  replacement: Record<string, unknown> | null;
  lastWindowKey: string | null;
  lastRunAt: string | null;
  lastResult: string | null;
}

export class ScheduleError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 422,
  ) {
    super(message);
    this.name = "ScheduleError";
  }
}

export function validateTimeZone(timezone: string): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date());
    return timezone;
  } catch {
    throw new ScheduleError("INVALID_TIMEZONE", "Choose a valid IANA time zone.");
  }
}

export function validateCron(cron: string): string {
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) {
    throw new ScheduleError("INVALID_CRON", "Use a five-field cron expression.");
  }
  const limits: Array<[number, number]> = [
    [0, 59],
    [0, 23],
    [1, 31],
    [1, 12],
    [0, 7],
  ];
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index];
    if (!/^[0-9*/,\-]+$/.test(field)) {
      throw new ScheduleError("INVALID_CRON", "The cron expression contains unsupported syntax.");
    }
    if (field === "*") continue;
    for (const value of field.split(",")) {
      const [range] = value.split("/");
      const bounds = range.split("-");
      for (const raw of bounds) {
        if (raw === "*") continue;
        const number = Number(raw);
        if (!Number.isInteger(number) || number < limits[index][0] || number > limits[index][1]) {
          throw new ScheduleError("INVALID_CRON", "The cron expression is outside the supported range.");
        }
      }
    }
  }
  return fields.join(" ");
}

function parseJson(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "string" || !value) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function toSchedule(row: Record<string, unknown>): ScheduleRecord {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    kind: "due_work",
    cron: String(row.cron),
    timezone: String(row.timezone ?? "UTC"),
    enabled: Number(row.enabled) === 1,
    revision: Number(row.revision ?? 1),
    automationId: typeof row.automation_id === "string" ? row.automation_id : null,
    platformStatus: String(row.platform_status ?? "pending"),
    lastError: typeof row.last_error === "string" ? row.last_error : null,
    replacement: parseJson(row.replacement_json),
    lastWindowKey: typeof row.last_window_key === "string" ? row.last_window_key : null,
    lastRunAt: typeof row.lastRunAt === "string" ? row.lastRunAt : null,
    lastResult: typeof row.lastResult === "string" ? row.lastResult : null,
  };
}

export function listSchedules(sqlite: Database.Database, workspaceId: string): ScheduleRecord[] {
  const rows = sqlite
    .prepare("SELECT * FROM schedules WHERE workspace_id = ? ORDER BY id")
    .all(workspaceId) as Record<string, unknown>[];
  return rows.map(toSchedule);
}

export function getSchedule(
  sqlite: Database.Database,
  workspaceId: string,
  scheduleId: string,
): ScheduleRecord | null {
  const row = sqlite
    .prepare("SELECT * FROM schedules WHERE id = ? AND workspace_id = ?")
    .get(scheduleId, workspaceId) as Record<string, unknown> | undefined;
  return row ? toSchedule(row) : null;
}

export function upsertSchedule(sqlite: Database.Database, input: ScheduleInput): ScheduleRecord {
  const id = input.id?.trim() || input.workspaceId;
  const cron = validateCron(input.cron);
  const timezone = validateTimeZone(input.timezone ?? "UTC");
  const existing = getSchedule(sqlite, input.workspaceId, id);
  const revision =
    existing && (existing.cron !== cron || existing.timezone !== timezone)
      ? existing.revision + 1
      : existing?.revision ?? 1;
  sqlite
    .prepare(
      `INSERT INTO schedules
       (id, workspace_id, kind, cron, timezone, enabled, revision, platform_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
       ON CONFLICT(id) DO UPDATE SET
         kind = excluded.kind, cron = excluded.cron, timezone = excluded.timezone,
         enabled = excluded.enabled, revision = excluded.revision,
         platform_status = CASE
           WHEN schedules.revision != excluded.revision THEN 'pending'
           ELSE schedules.platform_status
         END`,
    )
    .run(
      id,
      input.workspaceId,
      input.kind ?? "due_work",
      cron,
      timezone,
      input.enabled ? 1 : 0,
      revision,
    );
  return getSchedule(sqlite, input.workspaceId, id) as ScheduleRecord;
}

export function scheduledCommand(workspaceId: string, scheduleId: string): string[] {
  return [
    "npx",
    "tsx",
    "src/jobs/scheduled.ts",
    "--workspace-id",
    workspaceId,
    "--schedule-id",
    scheduleId,
  ];
}

export function scheduleWindowKey(
  schedule: Pick<ScheduleRecord, "cron" | "timezone">,
  now = new Date(),
): string {
  const [minute, hour] = schedule.cron.split(/\s+/);
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: schedule.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(
    formatter.formatToParts(now).map((part) => [part.type, part.value]),
  ) as Record<string, string>;
  const localDay = `${parts.year}-${parts.month}-${parts.day}`;
  const hourKey = hour === "*" ? parts.hour : hour.padStart(2, "0");
  const minuteKey = minute === "*" ? parts.minute : minute.padStart(2, "0");
  return `${schedule.timezone}:${localDay}T${hourKey}:${minuteKey}`;
}

export function markScheduleRun(
  sqlite: Database.Database,
  workspaceId: string,
  scheduleId: string,
  windowKey: string,
  result: string,
): boolean {
  const changed = sqlite
    .prepare(
      `UPDATE schedules SET last_window_key = ?, lastRunAt = ?, lastResult = ?
       WHERE id = ? AND workspace_id = ? AND enabled = 1
       AND (last_window_key IS NULL OR last_window_key != ?)`,
    )
    .run(windowKey, new Date().toISOString(), result, scheduleId, workspaceId, windowKey);
  return changed.changes === 1;
}

export function runBoundedDueWork(
  sqlite: Database.Database,
  workspaceId: string,
  limit = 20,
): { processed: number; skipped: number; limit: number } {
  const due = listDueFollowups(sqlite, workspaceId, new Date().toISOString()).slice(0, limit);
  let processed = 0;
  let skipped = 0;
  for (const followup of due) {
    const metadata = JSON.stringify({
      followupId: followup.id,
      dueAt: followup.dueAt,
      timezone: followup.timezone,
    });
    const exists = sqlite
      .prepare(
        `SELECT 1 FROM activities WHERE workspace_id = ? AND type = 'followup_due' AND metadata_json = ? LIMIT 1`,
      )
      .get(workspaceId, metadata);
    if (exists) {
      skipped += 1;
      continue;
    }
    recordActivity(sqlite, {
      workspaceId,
      opportunityId: followup.opportunityId,
      contactId: followup.contactId,
      type: "followup_due",
      text: `Follow-up is due: ${followup.reason} (saved in ${followup.timezone}).`,
      sourceAttribution: "scheduled_due_work",
      actorSource: "scheduled_worker",
      metadata: JSON.parse(metadata) as Record<string, unknown>,
    });
    processed += 1;
  }
  return { processed, skipped, limit };
}

export interface ReconcileResult {
  schedule: ScheduleRecord;
  changed: boolean;
}

/**
 * Reconcile the desired local schedule with Fly. A replacement is recorded
 * before a new automation is created so a crash cannot hide a partial change.
 */
export async function reconcileSchedule(
  sqlite: Database.Database,
  workspaceId: string,
  scheduleId: string,
  client: FlyAutomationClient | null,
  options: { spriteName?: string } = {},
): Promise<ReconcileResult> {
  const schedule = getSchedule(sqlite, workspaceId, scheduleId);
  if (!schedule) throw new ScheduleError("SCHEDULE_NOT_FOUND", "That schedule is not available.", 404);
  if (!client) {
    const message = "Fly control-plane access is not configured; the desired schedule is stored but not applied.";
    sqlite
      .prepare("UPDATE schedules SET platform_status = 'unavailable', last_error = ? WHERE id = ? AND workspace_id = ?")
      .run(message, scheduleId, workspaceId);
    return { schedule: getSchedule(sqlite, workspaceId, scheduleId) as ScheduleRecord, changed: false };
  }
  const spriteName = options.spriteName?.trim() || process.env.FLY_SPRITE_NAME?.trim() || "prospect-radar";
  try {
    const automations = await client.list(spriteName);
    const name = `prospect-radar-${schedule.id}`;
    const current = automations.find((item) => item.id === schedule.automationId) ??
      automations.find((item) => item.name === name);
    if (!schedule.enabled) {
      if (current?.state === "active") await client.pause(current.id);
      sqlite
        .prepare(
          `UPDATE schedules SET platform_status = 'disabled', automation_id = ?,
           replacement_json = NULL, last_error = NULL WHERE id = ? AND workspace_id = ?`,
        )
        .run(current?.id ?? schedule.automationId, scheduleId, workspaceId);
      return { schedule: getSchedule(sqlite, workspaceId, scheduleId) as ScheduleRecord, changed: true };
    }
    if (
      current &&
      current.state === "active" &&
      current.cron === schedule.cron &&
      current.timezone === schedule.timezone
    ) {
      sqlite
        .prepare(
          `UPDATE schedules SET platform_status = 'active', automation_id = ?, last_error = NULL,
           replacement_json = NULL WHERE id = ? AND workspace_id = ?`,
        )
        .run(current.id, scheduleId, workspaceId);
      return { schedule: getSchedule(sqlite, workspaceId, scheduleId) as ScheduleRecord, changed: false };
    }
    const needsReplacement = Boolean(current);
    if (current) {
      await client.pause(current.id);
      sqlite
        .prepare(
          `UPDATE schedules SET platform_status = 'reconciling', replacement_json = ?, last_error = NULL
           WHERE id = ? AND workspace_id = ?`,
        )
        .run(
          JSON.stringify({
            oldAutomationId: current.id,
            cron: schedule.cron,
            timezone: schedule.timezone,
            revision: schedule.revision,
          }),
          scheduleId,
          workspaceId,
        );
    }
    const created = await client.create({
      spriteName,
      name,
      cron: schedule.cron,
      timezone: schedule.timezone,
      command: scheduledCommand(workspaceId, schedule.id),
    });
    const verified = await client.verify(created.id);
    if (!verified) {
      sqlite
        .prepare(
          `UPDATE schedules SET platform_status = 'partial', automation_id = ?,
           last_error = ? WHERE id = ? AND workspace_id = ?`,
        )
        .run(
          created.id,
          "The replacement automation was created but its active state could not be verified.",
          scheduleId,
          workspaceId,
        );
      return { schedule: getSchedule(sqlite, workspaceId, scheduleId) as ScheduleRecord, changed: true };
    }
    sqlite
      .prepare(
        `UPDATE schedules SET platform_status = 'active', automation_id = ?,
         replacement_json = NULL, last_error = NULL WHERE id = ? AND workspace_id = ?`,
      )
      .run(created.id, scheduleId, workspaceId);
    return {
      schedule: getSchedule(sqlite, workspaceId, scheduleId) as ScheduleRecord,
      changed: true || needsReplacement,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The schedule could not be reconciled.";
    sqlite
      .prepare(
        `UPDATE schedules SET platform_status = CASE WHEN replacement_json IS NOT NULL THEN 'partial' ELSE 'pending' END,
         last_error = ? WHERE id = ? AND workspace_id = ?`,
      )
      .run(message, scheduleId, workspaceId);
    return { schedule: getSchedule(sqlite, workspaceId, scheduleId) as ScheduleRecord, changed: false };
  }
}

export function startScheduledWindow(
  sqlite: Database.Database,
  workspaceId: string,
  scheduleId: string,
): { status: "disabled" | "duplicate" | "started"; schedule: ScheduleRecord | null } {
  const schedule = getSchedule(sqlite, workspaceId, scheduleId);
  if (!schedule) return { status: "duplicate", schedule: null };
  if (!schedule.enabled) return { status: "disabled", schedule };
  const key = scheduleWindowKey(schedule);
  const started = markScheduleRun(sqlite, workspaceId, scheduleId, key, "started");
  if (!started) return { status: "duplicate", schedule };
  return { status: "started", schedule };
}
