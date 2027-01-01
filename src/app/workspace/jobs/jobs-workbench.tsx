"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Panel, PanelBody, PanelHeader, Button } from "@/components/ui";
import { formatDateTime } from "@/lib/workspace-format";
import type { StagingJobRecord } from "@/modules/jobs/postgres";
import type { StagingScheduleRecord } from "@/modules/jobs/postgres-schedules";

async function fetchCsrfToken(): Promise<string | null> {
  try {
    const response = await fetch("/api/auth/csrf", { cache: "no-store" });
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

const STATE_LABELS: Record<string, string> = {
  queued: "Queued",
  running: "Searching",
  completed: "Completed",
  succeeded: "Completed",
  failed: "Needs another try",
  canceled: "Canceled",
  cancelled: "Canceled",
};

const ERROR_LABELS: Record<string, string> = {
  AUTHENTICATION_FAILED: "The search service is not connected.",
  RATE_LIMITED: "The search limit was reached. Try again later.",
  PROVIDER_UNAVAILABLE: "The search service is temporarily unavailable.",
  TIMEOUT: "The search took too long.",
  BUDGET_EXHAUSTED: "This workspace has used its search allowance.",
  BUDGET_NOT_CONFIGURED: "Search allowances are not set up.",
};

const INTERVAL_OPTIONS: Array<{ seconds: number; label: string }> = [
  { seconds: 3600, label: "Every hour" },
  { seconds: 21600, label: "Every 6 hours" },
  { seconds: 43200, label: "Every 12 hours" },
  { seconds: 86400, label: "Every day" },
  { seconds: 259200, label: "Every 3 days" },
  { seconds: 604800, label: "Every week" },
];

function summarizeResult(result: unknown): string {
  if (!result || typeof result !== "object") return "Search completed.";
  const data = result as Record<string, unknown>;
  const created = typeof data.created === "number" ? data.created : null;
  const updated = typeof data.updated === "number" ? data.updated : null;
  const queries = typeof data.queries === "number" ? data.queries : null;
  if (created !== null) {
    const found = `${created} new ${created === 1 ? "opportunity" : "opportunities"}`;
    const refreshed =
      updated && updated > 0
        ? `, ${updated} refreshed`
        : "";
    return `${found}${refreshed}${queries ? ` from ${queries} ${queries === 1 ? "search" : "searches"}` : ""}.`;
  }
  return "Search completed.";
}

function failureReason(job: StagingJobRecord): string | null {
  if (!job.lastErrorCode && !job.lastError) return null;
  if (job.lastErrorCode && ERROR_LABELS[job.lastErrorCode]) {
    return ERROR_LABELS[job.lastErrorCode]!;
  }
  return "The search did not finish. Try again later.";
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
  const discoveryAvailable = flags.discoveryEnabled && flags.workerEnabled;
  const scheduleAvailable = flags.scheduledDiscoveryEnabled && flags.discoveryEnabled && flags.workerEnabled;
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [enabled, setEnabled] = useState(initialSchedule.enabled);
  const [consent, setConsent] = useState(initialSchedule.consent);
  const initialInterval =
    INTERVAL_OPTIONS.find((option) => option.seconds === initialSchedule.intervalSeconds)?.seconds ??
    INTERVAL_OPTIONS[3]!.seconds;
  const [intervalSeconds, setIntervalSeconds] = useState(String(initialInterval));

  async function post(path: string, body: Record<string, unknown>, method = "POST") {
    if (pending) return null;
    setError("");
    setMessage("");
    try {
      const token = await fetchCsrfToken();
      if (!token) {
        setError("Your session form expired. Reload and try again.");
        return null;
      }
      const response = await fetch(path, {
        method,
        headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
        body: JSON.stringify(body),
      });
      if (response.status === 401) {
        router.replace("/login");
        return null;
      }
      const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (!response.ok) {
        setError(typeof data?.error === "string" ? data.error : "That change could not be saved.");
        return null;
      }
      return data;
    } catch {
      setError("Prospect Radar could not be reached. Nothing was changed.");
      return null;
    }
  }

  async function runNow() {
    if (pending || !discoveryAvailable) return;
    setPending("search");
    try {
      const data = await post("/api/jobs", { action: "enqueue-manual" });
      if (!data) return;
      setMessage(
        data.created === false
          ? "A search is already waiting to run."
          : "Your search is queued. New opportunities will appear on Radar when it runs.",
      );
      router.refresh();
    } finally {
      setPending(null);
    }
  }

  async function cancelJob(jobId: string) {
    if (pending) return;
    setPending(`cancel-${jobId}`);
    try {
      const data = await post("/api/jobs", { action: "cancel", jobId });
      if (!data) return;
      setMessage(data.canceled ? "Search canceled." : "That search could no longer be canceled.");
      router.refresh();
    } finally {
      setPending(null);
    }
  }

  async function saveSchedule(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (!scheduleAvailable && enabled) {
      setError("Scheduled searches are not available on this deployment right now.");
      return;
    }
    setPending("schedule");
    try {
      const data = await post(
        "/api/schedules",
        {
          enabled,
          consent,
          intervalSeconds: Number(intervalSeconds),
        },
        "PATCH",
      );
      if (!data) return;
      setMessage(enabled ? "Discovery schedule saved." : "Discovery schedule turned off.");
      router.refresh();
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      <Panel>
        <PanelHeader
          title="Find new opportunities now"
          description="Run a fresh search using your active opportunity preferences and confirmed profile facts."
          action={
            <Button
              type="button"
              variant="primary"
              disabled={pending !== null || !discoveryAvailable}
              onClick={() => void runNow()}
            >
              {pending === "search" ? "Starting..." : "Start a search"}
            </Button>
          }
        />
        <PanelBody>
          {!discoveryAvailable ? (
            <p className="small muted" style={{ margin: 0 }}>
              Search is not available right now. You can still update your profile,
              opportunity preferences and Box evidence.
            </p>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>
              Searches use your active Career, Client acquisition and Project discovery
              preferences. Results appear on Radar for you to review.
            </p>
          )}
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          {message ? <p className="form-success" role="status">{message}</p> : null}
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader
          title="Recent searches"
          description="What Prospect Radar has looked for and what it found."
        />
        <PanelBody>
          {initialJobs.length === 0 ? (
            <p className="small muted">No searches have run yet.</p>
          ) : (
            <div className="stack-sm">
              {initialJobs.map((job) => {
                const reason = failureReason(job);
                return (
                  <div key={job.id} className="panel" style={{ padding: "0.85rem" }}>
                    <div className="row-between">
                      <div>
                        <strong>Opportunity search</strong>{" "}
                        <span className="badge">{STATE_LABELS[job.state] ?? "Updated"}</span>
                        <div className="small muted">
                          Started {formatDateTime(job.createdAt)}
                        </div>
                        {job.state === "completed" ? (
                          <div className="small">{summarizeResult(job.result)}</div>
                        ) : null}
                        {reason ? <div className="small">{reason}</div> : null}
                      </div>
                      {job.state === "queued" || job.state === "running" ? (
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={pending !== null}
                          onClick={() => void cancelJob(job.id)}
                        >
                          {pending === `cancel-${job.id}` ? "Canceling..." : "Cancel"}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader
          title="Keep Radar fresh automatically"
          description="Off by default. Scheduled searches only run while you have given consent."
        />
        <PanelBody>
          <p className="small muted" style={{ marginTop: 0 }}>
            {initialSchedule.nextRunAt && enabled
              ? `Next search: ${formatDateTime(initialSchedule.nextRunAt)}`
              : "No automatic search is scheduled."}
            {initialSchedule.lastRunAt
              ? ` · Last search: ${formatDateTime(initialSchedule.lastRunAt)}`
              : ""}
          </p>
          {!scheduleAvailable ? (
            <p className="small muted">
              Scheduled searches are not available on this deployment right now.
            </p>
          ) : null}
          <form className="auth-form" onSubmit={saveSchedule}>
            <label className="small">
              <input
                type="checkbox"
                checked={consent}
                onChange={(event) => {
                  setConsent(event.target.checked);
                  if (!event.target.checked) setEnabled(false);
                }}
              />{" "}
              I&apos;m happy for Prospect Radar to run these searches automatically for
              this workspace.
            </label>
            <label className="small">
              <input
                type="checkbox"
                checked={enabled}
                disabled={!consent || !scheduleAvailable}
                onChange={(event) => setEnabled(event.target.checked)}
              />{" "}
              Turn scheduled discovery on
            </label>
            <div className="field">
              <label className="field-label" htmlFor="schedule-interval">
                Search frequency
              </label>
              <select
                id="schedule-interval"
                className="field-input"
                value={intervalSeconds}
                disabled={!scheduleAvailable}
                onChange={(event) => setIntervalSeconds(event.target.value)}
              >
                {INTERVAL_OPTIONS.map((option) => (
                  <option key={option.seconds} value={option.seconds}>{option.label}</option>
                ))}
              </select>
            </div>
            <div className="row">
              <Button type="submit" variant="primary" disabled={pending !== null}>
                {pending === "schedule" ? "Saving..." : "Save schedule"}
              </Button>
            </div>
          </form>
        </PanelBody>
      </Panel>
    </>
  );
}
