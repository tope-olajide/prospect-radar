export interface ScheduleInput {
  workspaceId: string;
  cron: string;
  enabled: boolean;
}

export function upsertSchedule(sqlite: any, input: ScheduleInput): void {
  const id = input.workspaceId;
  sqlite.prepare("INSERT INTO schedules (id, workspace_id, cron, enabled) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET cron=excluded.cron, enabled=excluded.enabled").run(
    id, input.workspaceId, input.cron, input.enabled ? 1 : 0
  );
}

export function listSchedules(sqlite: any, workspaceId: string) {
  return sqlite.prepare("SELECT * FROM schedules WHERE workspace_id = ?").all(workspaceId);
}
