"use client";

import { useEffect, useState } from "react";
import { Panel, PanelBody, PanelHeader, StatusBadge } from "@/components/ui";
import { ApiRequestError, mutateJson, readJson } from "@/lib/client-api";

interface Schedule {
  id: string;
  cron: string;
  timezone: string;
  enabled: boolean;
  revision: number;
  automationId: string | null;
  platformStatus: string;
  lastError: string | null;
  lastRunAt: string | null;
  lastResult: string | null;
}

export function ScheduleClient() {
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [cron, setCron] = useState("*/15 * * * *");
  const [timezone, setTimezone] = useState("UTC");
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    readJson<{ schedules: Schedule[] }>("/api/schedules")
      .then((data) => {
        const current = data.schedules[0];
        if (!current) return;
        setSchedule(current);
        setCron(current.cron);
        setTimezone(current.timezone);
        setEnabled(current.enabled);
      })
      .catch(() => setError("Schedules could not be loaded."))
      .finally(() => setLoading(false));
  }, []);

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const data = await mutateJson<{ schedule: Schedule }>("/api/schedules", "PUT", {
        cron,
        timezone,
        enabled,
      });
      setSchedule(data.schedule);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : "The schedule could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel className="fd-settings-schedule">
      <PanelHeader
        title="Due-work schedule"
        description="Fly wakes a fixed, server-owned command. It only records due reminders and never sends a message."
        action={schedule ? <StatusBadge>{schedule.platformStatus}</StatusBadge> : null}
      />
      <PanelBody>
        {loading ? <p className="small muted">Loading schedule…</p> : null}
        {error ? <p className="field-error" role="alert">{error}</p> : null}
        <form
          className="row filters-row"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label className="field">
            <span>Cron expression</span>
            <input value={cron} onChange={(event) => setCron(event.target.value)} aria-label="Cron expression" />
          </label>
          <label className="field">
            <span>IANA time zone</span>
            <input value={timezone} onChange={(event) => setTimezone(event.target.value)} aria-label="IANA time zone" />
          </label>
          <label className="row small" style={{ alignSelf: "end" }}>
            <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
            Enabled
          </label>
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
            {busy ? "Saving…" : "Save schedule"}
          </button>
        </form>
        {schedule ? (
          <p className="small muted">
            Revision {schedule.revision} · {schedule.automationId ? `Automation ${schedule.automationId}` : "No automation linked"}
            {schedule.lastRunAt ? ` · Last run ${new Date(schedule.lastRunAt).toLocaleString()}` : ""}
            {schedule.lastError ? ` · ${schedule.lastError}` : ""}
          </p>
        ) : null}
      </PanelBody>
    </Panel>
  );
}
