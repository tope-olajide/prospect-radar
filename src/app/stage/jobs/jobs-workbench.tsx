"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Panel, PanelBody, PanelHeader } from "@/components/ui";
import type { StagingJobRecord } from "@/modules/jobs/postgres";
import type { StagingScheduleRecord } from "@/modules/jobs/postgres-schedules";

async function fetchCsrfToken(): Promise<string | null> {
  try {
    const response = await fetch("/api/stage/auth/csrf", { cache: "no-store" });
    if (!response.ok) return null;
    const data = (await response.json()) as { csrfToken?: unknown };
    return typeof data.csrfToken === "string" ? data.csrfToken : null;
  } catch {
    return null;
  }
}

type JobsFlags = {
  workerEnabled: boolean;
  discoveryEnabled: boolean;
  scheduledDiscoveryEnabled: boolean;
};

function summarizeResult(result: unknown): string {
  if (result === null || result === undefined) return "";
  if (typeof result === "string") return result.slice(0, 160);
  try {
    return JSON.stringify(result).slice(0, 220);
  } catch {
    return "";
  }
}

export function JobsWorkbench({
  initialJobs,
  initialSchedule,
  flags,
}: {
  initialJobs: StagingJobRecord[];
  initialSchedule: StagingScheduleRecord;
  flags: JobsFlags;
}) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [dedupeKey, setDedupeKey] = useState("");
  const [enabled, setEnabled] = useState(initialSchedule.enabled);
  const [consent, setConsent] = useState(initialSchedule.consent);
  const [intervalSeconds, setIntervalSeconds] = useState(
    String(initialSchedule.intervalSeconds),
  );

  async function sendJobAction(body: Record<string, unknown>, pendingLabel: string) {
    if (pending) return;
    setPending(pendingLabel);
    setMessage("");
    setError("");
    try {
      const csrfToken = await fetchCsrfToken();
      if (!csrfToken) {
        setError("Unable to start the change. Please reload and try again.");
        return;
      }
      const response = await fetch("/api/stage/jobs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify(body),
      });
      if (response.status === 401) {
        router.replace("/stage/login");
        return;
      }
      const data = (await response.json().catch(() => null)) as
        | {
            error?: unknown;
            created?: boolean;
            canceled?: boolean;
            tick?: { outcome?: string; code?: string; jobId?: string | null };
          }
        | null;
      if (!response.ok) {
        setError(typeof data?.error === "string" ? data.error : "The job request failed.");
        return;
      }
      if (body.action === "run-tick") {
        const outcome = data?.tick?.outcome ?? "empty";
        setMessage(
          outcome === "empty"
            ? "Manual worker tick ran: no due job was claimed."
            : `Manual worker tick: ${outcome}${data?.tick?.code ? ` (${data.tick.code})` : ""}.`,
        );
      } else if (body.action === "enqueue-manual") {
        setMessage(data?.created === false ? "That job already exists." : "Manual discovery job queued.");
        setDedupeKey("");
      } else {
        setMessage(data?.canceled ? "Job canceled." : "The job was not in a cancellable state.");
      }
      router.refresh();
    } catch {
      setError("The job request failed.");
    } finally {
      setPending(null);
    }
  }

  async function handleSchedule(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    const parsedInterval = Number(intervalSeconds);
    if (!Number.isInteger(parsedInterval) || parsedInterval < 300 || parsedInterval > 604800) {
      setError("Use an interval between 300 and 604800 seconds.");
      return;
    }
    setPending("schedule");
    setMessage("");
    setError("");
    try {
      const csrfToken = await fetchCsrfToken();
      if (!csrfToken) {
        setError("Unable to start the change. Please reload and try again.");
        return;
      }
      const response = await fetch("/api/stage/schedules", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify({
          enabled,
          consent,
          intervalSeconds: parsedInterval,
        }),
      });
      if (response.status === 401) {
        router.replace("/stage/login");
        return;
      }
      const data = (await response.json().catch(() => null)) as
        | { error?: unknown }
        | null;
      if (!response.ok) {
        setError(
          typeof data?.error === "string" ? data.error : "The schedule could not be saved.",
        );
        return;
      }
      setMessage("Schedule settings saved.");
      router.refresh();
    } catch {
      setError("The schedule could not be saved.");
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      <Panel>
        <PanelHeader
          title="Manual worker trigger"
          description="The background worker is off unless its staging flag is enabled."
          action={
            <Button
              type="button"
              variant="primary"
              disabled={pending !== null}
              onClick={() => void sendJobAction({ action: "run-tick" }, "tick")}
            >
              {pending === "tick" ? "Running." : "Run one job"}
            </Button>
          }
        />
        <PanelBody>
          <p className="small muted" style={{ marginTop: 0 }}>
            Worker background loop: {flags.workerEnabled ? "enabled" : "disabled"}. Manual
            discovery execution: {flags.discoveryEnabled ? "enabled" : "disabled"}.
            Scheduled discovery execution: {flags.scheduledDiscoveryEnabled ? "enabled" : "disabled"}.
          </p>
          {error ? (
            <p className="alert alert-error" role="alert">
              {error}
            </p>
          ) : null}
          {message ? (
            <p className="alert alert-success" role="status">
              {message}
            </p>
          ) : null}
          <form
            className="auth-form"
            onSubmit={(event) => {
              event.preventDefault();
              void sendJobAction(
                dedupeKey.trim()
                  ? { action: "enqueue-manual", dedupeKey: dedupeKey.trim() }
                  : { action: "enqueue-manual" },
                "enqueue",
              );
            }}
          >
            <div className="field">
              <label className="field-label" htmlFor="manual-dedupe">
                Idempotency key (optional)
              </label>
              <input
                id="manual-dedupe"
                className="field-input"
                value={dedupeKey}
                maxLength={240}
                onChange={(event) => setDedupeKey(event.target.value)}
                placeholder="Reuse the same key to avoid a duplicate queue entry"
              />
            </div>
            <div className="row">
              <Button type="submit" variant="primary" disabled={pending !== null}>
                {pending === "enqueue" ? "Queueing." : "Queue manual discovery job"}
              </Button>
            </div>
          </form>
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader
          title="Queued and recent jobs"
          description="Jobs are claimed with PostgreSQL leases and fenced updates."
        />
        <PanelBody>
          {initialJobs.length === 0 ? (
            <p className="small muted">No jobs are recorded for this workspace.</p>
          ) : (
            <div className="stack-sm">
              {initialJobs.map((job) => (
                <div key={job.id} className="panel" style={{ padding: "0.75rem" }}>
                  <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <strong>{job.kind}</strong>{" "}
                      <span className="small muted">{job.state}</span>
                      <div className="small muted">
                        Attempts {job.attempts}/{job.maxAttempts} - created{" "}
                        {new Date(job.createdAt).toLocaleString()}
                      </div>
                      {job.lastErrorCode ? (
                        <div className="small">
                          Last error: {job.lastErrorCode}
                          {job.lastError ? ` - ${job.lastError}` : ""}
                        </div>
                      ) : null}
                      {job.result ? (
                        <div className="small muted">Result: {summarizeResult(job.result)}</div>
                      ) : null}
                    </div>
                    {job.state === "queued" || job.state === "running" ? (
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={pending !== null}
                        onClick={() =>
                          void sendJobAction(
                            { action: "cancel", jobId: job.id },
                            `cancel-${job.id}`,
                          )
                        }
                      >
                        {pending === `cancel-${job.id}` ? "Canceling." : "Cancel"}
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader
          title="Scheduled discovery"
          description="Disabled by default. Enabling requires explicit workspace consent."
        />
        <PanelBody>
          <p className="small muted" style={{ marginTop: 0 }}>
            Current schedule: revision {initialSchedule.revision}
            {initialSchedule.updatedAt
              ? ` - updated ${new Date(initialSchedule.updatedAt).toLocaleString()}`
              : " - not configured"}
            {initialSchedule.nextRunAt
              ? ` - next run ${new Date(initialSchedule.nextRunAt).toLocaleString()}`
              : ""}
            {initialSchedule.lastRunAt
              ? ` - last run ${new Date(initialSchedule.lastRunAt).toLocaleString()}`
              : ""}
          </p>
          <form className="auth-form" onSubmit={handleSchedule}>
            <label className="small">
              <input
                type="checkbox"
                checked={consent}
                onChange={(event) => {
                  setConsent(event.target.checked);
                  if (!event.target.checked) setEnabled(false);
                }}
              />{" "}
              I consent to scheduled discovery for this workspace.
            </label>
            <label className="small">
              <input
                type="checkbox"
                checked={enabled}
                disabled={!consent}
                onChange={(event) => setEnabled(event.target.checked)}
              />{" "}
              Enable the discovery schedule
            </label>
            <div className="field">
              <label className="field-label" htmlFor="schedule-interval">
                Interval in seconds (300 to 604800)
              </label>
              <input
                id="schedule-interval"
                className="field-input"
                type="number"
                min={300}
                max={604800}
                value={intervalSeconds}
                onChange={(event) => setIntervalSeconds(event.target.value)}
              />
            </div>
            <div className="row">
              <Button type="submit" variant="primary" disabled={pending !== null}>
                {pending === "schedule" ? "Saving." : "Save schedule"}
              </Button>
            </div>
          </form>
        </PanelBody>
      </Panel>
    </>
  );
}
