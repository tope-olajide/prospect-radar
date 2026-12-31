"use client";

import { useEffect, useState } from "react";
import { EmptyState, Panel, PanelBody, PanelHeader, StatusBadge } from "@/components/ui";
import { ApiRequestError, mutateJson, readJson } from "@/lib/client-api";

type AgentStep = {
  stepKey: string;
  name: string;
  status: string;
  durationMs: number;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  error: string | null;
  artifactRefs: string[];
};

type AgentRun = {
  id: string;
  status: string;
  statusDetail: string | null;
  instruction: string | null;
  trackIds: string[];
  plan: { purpose: string; steps: Array<{ tool: string; args: Record<string, unknown> }> };
  budget: { maxSteps: number; maxMs: number; maxCredits: number };
  createdAt: string;
  finishedAt: string | null;
  result: Record<string, unknown>;
  steps: AgentStep[];
  jobId: string | null;
  pauseRequested: boolean;
  cancelRequested: boolean;
};

const ACTIVE = ["queued", "running", "paused"];

export function AgentWorkspace() {
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSelectedId(new URLSearchParams(window.location.search).get("run") ?? "");
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      readJson<{ runs: AgentRun[] }>("/api/runs")
        .then((data) => {
          if (cancelled) return;
          setRuns(data.runs);
          setError("");
        })
        .catch(() => {
          if (!cancelled) setError("Agent runs could not be loaded.");
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!runs.some((run) => ACTIVE.includes(run.status))) return;
    const timer = setInterval(() => {
      readJson<{ runs: AgentRun[] }>("/api/runs")
        .then((data) => setRuns(data.runs))
        .catch(() => undefined);
    }, 2000);
    return () => clearInterval(timer);
  }, [runs]);

  const control = async (runId: string, action: string) => {
    setBusy(true);
    setError("");
    try {
      const data = await mutateJson<{ run: AgentRun }>(`/api/runs/${runId}/control`, "POST", { action });
      setRuns((current) => current.map((item) => (item.id === runId ? data.run : item)));
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : "The run could not be updated.");
    } finally {
      setBusy(false);
    }
  };

  const selected = runs.find((run) => run.id === selectedId) ?? runs[0] ?? null;

  return (
    <div className="page-stack fd-agent">
      <header className="fd-card fd-module-hero">
        <div>
          <p className="eyebrow">Agent activity</p>
          <h1>Plans first. Actions after approval.</h1>
          <p>
            Inspect proposed steps, checkpoint progress, and redacted tool inputs. A plan never runs until you approve it,
            and failures stay visible.
          </p>
        </div>
      </header>
      {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
      {loading ? (
        <p className="small muted" role="status">Loading agent runs…</p>
      ) : runs.length === 0 ? (
        <EmptyState
          title="No agent plans yet"
          description="Open Ask Prospect Radar and build a plan from your active tracks. A plan does not execute until you approve it."
        />
      ) : (
        <div className="grid-two fd-agent-grid">
          <Panel className="fd-agent-runs">
            <PanelHeader title="Runs" description="Newest first" />
            <PanelBody>
              <ul className="stack-sm" aria-label="Agent runs">
                {runs.map((run) => (
                  <li key={run.id}>
                    <button
                      type="button"
                      className={`btn btn-ghost btn-sm ${selected?.id === run.id ? "is-selected" : ""}`}
                      aria-current={selected?.id === run.id ? "true" : undefined}
                      onClick={() => setSelectedId(run.id)}
                    >
                      {run.plan.purpose || "Workspace review"}
                    </button>{" "}
                    <StatusBadge tone={run.status === "completed" ? "cyan" : run.status.includes("fail") ? "rose" : "neutral"}>
                      {run.status.replaceAll("_", " ")}
                    </StatusBadge>
                  </li>
                ))}
              </ul>
            </PanelBody>
          </Panel>
          {selected ? (
            <Panel className="fd-agent-run">
              <PanelHeader
                title="Selected run"
                description={`Triggered ${new Date(selected.createdAt).toLocaleString()}`}
                action={
                  <StatusBadge tone={selected.status === "completed" ? "cyan" : selected.status.includes("fail") ? "rose" : "neutral"}>
                    {selected.status.replaceAll("_", " ")}
                  </StatusBadge>
                }
              />
              <PanelBody>
                <dl className="detail-grid small">
                  <div><dt>Instruction</dt><dd>{selected.instruction || "No extra instruction"}</dd></div>
                  <div><dt>Tracks</dt><dd>{selected.trackIds.join(", ") || "No active track selected"}</dd></div>
                  <div><dt>Job</dt><dd>{selected.jobId ? selected.jobId.slice(0, 12) : "Not queued"}</dd></div>
                  <div><dt>Budget</dt><dd>{selected.budget.maxSteps} steps · {Math.round(selected.budget.maxMs / 1000)}s</dd></div>
                  <div>
                    <dt>Usage</dt>
                    <dd>
                      {typeof selected.result.completed === "number" ? selected.result.completed : 0} completed ·{" "}
                      {typeof selected.result.failed === "number" ? selected.result.failed : 0} failed ·{" "}
                      {typeof selected.result.elapsedMs === "number" ? selected.result.elapsedMs : 0}ms
                    </dd>
                  </div>
                  <div>
                    <dt>Sources</dt>
                    <dd>{selected.plan.steps.map((step) => step.tool).join(", ")}</dd>
                  </div>
                </dl>
                {selected.statusDetail ? <p className="small muted">{selected.statusDetail}</p> : null}
                <div className="row">
                  {["queued", "running"].includes(selected.status) ? (
                    <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void control(selected.id, "pause")}>Pause run</button>
                  ) : null}
                  {selected.status === "paused" ? (
                    <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void control(selected.id, "resume")}>Resume run</button>
                  ) : null}
                  {!["completed", "cancelled"].includes(selected.status) ? (
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void control(selected.id, "cancel")}>Cancel run</button>
                  ) : null}
                  {["failed", "cancelled", "completed_with_errors"].includes(selected.status) ? (
                    <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void control(selected.id, "retry")}>Retry run</button>
                  ) : null}
                </div>
                <ol className="stack-sm" aria-label="Run steps">
                  {selected.plan.steps.map((step, index) => {
                    const progress = selected.steps.find((item) => item.stepKey === `step-${index + 1}`);
                    return (
                      <li key={`${step.tool}-${index}`} className="fd-agent-step">
                        <div className="row-between">
                          <strong>{step.tool}</strong>
                          <StatusBadge tone={progress?.status === "completed" ? "cyan" : progress?.status === "failed" ? "rose" : "neutral"}>
                            {progress?.status ?? "pending"}
                          </StatusBadge>
                        </div>
                        {progress ? (
                          <>
                            <p className="small muted">Checkpoint {progress.stepKey} · {progress.durationMs}ms</p>
                            {progress.error ? <p className="small field-error">{progress.error}</p> : null}
                            {progress.artifactRefs.length > 0 ? (
                              <p className="small muted">Artifacts: {progress.artifactRefs.join(", ")}</p>
                            ) : null}
                            <details>
                              <summary className="small">Redacted step detail</summary>
                              <pre className="small overflow-auto">{JSON.stringify({ input: progress.input, output: progress.output }, null, 2)}</pre>
                            </details>
                          </>
                        ) : null}
                      </li>
                    );
                  })}
                </ol>
              </PanelBody>
            </Panel>
          ) : null}
        </div>
      )}
    </div>
  );
}
