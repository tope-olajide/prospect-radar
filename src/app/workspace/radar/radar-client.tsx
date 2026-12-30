"use client";

import { useEffect, useState } from "react";
import {
  EmptyState,
  Panel,
  PanelBody,
  PanelHeader,
  StatusBadge,
} from "@/components/ui";
import { mutateJson, readJson } from "@/lib/client-api";

type Run = {
  id: string;
  kind: string;
  status: string;
  total: number;
  completed: number;
  failed: number;
  queued: number;
  createdAt: string;
  jobs: Array<{ id: string; state: string; attempts: number; lastError: string | null }>;
};
type Step = { key: string; status: string; checkpoint: Record<string, unknown>; updatedAt: string };
type Opportunity = {
  id: string;
  title: string;
  url: string;
  provider: string;
  organization: string | null;
  description: string | null;
  location: string | null;
  workMode: string | null;
  availability: string;
  stage: string;
  priority: string | null;
  score: Record<string, unknown> | null;
  nextAction: string | null;
  publishedAt: string | null;
  firstSeenAt: string;
  verifiedAt: string | null;
  version: number;
  observations: Array<{
    id: string;
    provider: string;
    sourceUrl: string;
    applicationUrl: string | null;
    excerpt: string;
    observedAt: string;
    verificationStatus: string;
  }>;
  assessments: Array<{
    trackId: string;
    assessment: {
      explanation?: string;
      dimensions?: Array<{
        name: string;
        score: number | null;
        weight: number;
        explanation: string;
        mandatoryStatus?: string | null;
      }>;
      unknowns?: string[];
      nextAction?: string | null;
    };
  }>;
};

function toneFor(priority: string | null): "cyan" | "amber" | "rose" | "neutral" {
  if (priority === "High") return "cyan";
  if (priority === "Review") return "amber";
  if (priority === "Disqualified") return "rose";
  return "neutral";
}

function stageLabel(stage: string): string {
  if (stage === "saved") return "Saved";
  if (stage === "dismissed") return "Dismissed";
  return "New";
}

export function RadarClient() {
  const [run, setRun] = useState<Run | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [items, setItems] = useState<Opportunity[]>([]);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<Opportunity | null>(null);
  const [priority, setPriority] = useState("");
  const [stage, setStage] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadRun() {
    const data = await readJson<{ run: Run | null; steps: Step[] }>("/api/scans");
    setRun(data.run);
    setSteps(data.steps);
  }

  async function loadOpportunities(params: {
    priority?: string;
    stage?: string;
    query?: string;
    cursor?: string;
    append?: boolean;
  } = {}) {
    const search = new URLSearchParams();
    if (params.priority) search.set("priority", params.priority);
    if (params.stage) search.set("stage", params.stage);
    if (params.query) search.set("q", params.query);
    if (params.cursor) search.set("cursor", params.cursor);
    const data = await readJson<{
      items: Opportunity[];
      total: number;
      nextCursor: string | null;
    }>(`/api/opportunities?${search.toString()}`);
    setItems((current) => (params.append ? [...current, ...data.items] : data.items));
    setTotal(data.total);
    setNextCursor(data.nextCursor);
  }

  useEffect(() => {
    Promise.all([loadRun(), loadOpportunities()])
      .catch((caught) => setError(caught instanceof Error ? caught.message : "The Radar could not be loaded."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!run || (run.status !== "queued" && run.status !== "running")) return;
    const timer = setInterval(() => {
      void loadRun().catch(() => undefined);
    }, 1500);
    return () => clearInterval(timer);
  }, [run?.id, run?.status]);

  useEffect(() => {
    if (!run || (run.status !== "completed" && run.status !== "partial" && run.status !== "failed")) return;
    void loadOpportunities({ priority, stage, query }).catch(() => undefined);
  }, [run?.status]);

  async function startScan() {
    setScanning(true);
    setError("");
    setNotice("");
    try {
      const result = await mutateJson<{ runId: string }>("/api/scans", "POST", {
        idempotencyKey: crypto.randomUUID(),
      });
      setNotice("Scan queued. Progress is saved as each source finishes.");
      const data = await readJson<{ run: Run | null; steps: Step[] }>(`/api/runs/${result.runId}`);
      setRun(data.run);
      setSteps(data.steps);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The scan could not be started.");
    } finally {
      setScanning(false);
    }
  }

  async function applyFilters() {
    setError("");
    try {
      await loadOpportunities({ priority, stage, query });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The results could not be loaded.");
    }
  }

  async function openDetail(id: string) {
    setError("");
    try {
      const data = await readJson<{ opportunity: Opportunity }>(`/api/opportunities/${id}`);
      setSelected(data.opportunity);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The opportunity could not be opened.");
    }
  }

  async function changeStage(opportunity: Opportunity, nextStage: "new" | "saved" | "dismissed") {
    setError("");
    try {
      const data = await mutateJson<{ opportunity: Opportunity }>(
        `/api/opportunities/${opportunity.id}`,
        "PATCH",
        { stage: nextStage, version: opportunity.version },
      );
      const updated = data.opportunity;
      setItems((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      if (selected?.id === updated.id) setSelected(updated);
      setNotice(`Opportunity marked ${stageLabel(nextStage).toLowerCase()}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The opportunity could not be updated.");
    }
  }

  const stepErrors = steps
    .map((step) => step.checkpoint.error)
    .filter((value): value is string => typeof value === "string" && value.length > 0);
  const jobError = run?.jobs.find((job) => job.lastError)?.lastError;
  const active = run?.status === "queued" || run?.status === "running";
  const done = run?.total ? Math.round((run.completed / run.total) * 100) : 0;

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Radar</p>
          <h1>Source-backed Career opportunities</h1>
          <p>Results appear only after a real source returns them. Every card keeps the observation that found it.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={startScan} disabled={scanning || active}>
          {active ? "Scan in progress…" : scanning ? "Starting…" : "Start Career scan"}
        </button>
      </header>

      {error ? <p className="notice notice-error" role="alert">{error}</p> : null}
      {notice ? <p className="notice notice-success" role="status">{notice}</p> : null}

      <Panel>
        <PanelHeader
          title="Latest run"
          description="Saved progress and source outcomes"
          action={<StatusBadge tone={run?.status === "completed" ? "cyan" : run?.status === "failed" ? "rose" : "neutral"}>{run?.status ?? "Not started"}</StatusBadge>}
        />
        <PanelBody>
          <div className="grid-two" style={{ alignItems: "center" }}>
            <div className="radar-visual" role="img" aria-label={`Scan ${run?.status ?? "not started"}, ${done}% of jobs complete`}>
              <span className="radar-label">{run ? `${done}% · ${run.status}` : "No persisted scan"}</span>
            </div>
            <div className="stack-sm" role="status" aria-live="polite">
              <p style={{ margin: 0 }}>
                {run
                  ? `${run.completed} of ${run.total} jobs completed${run.failed ? `, ${run.failed} failed` : ""}.`
                  : "Start a scan after confirming profile facts and provider budgets."}
              </p>
              <p className="small muted" style={{ margin: 0 }}>
                {steps.length} checkpointed steps. {stepErrors.length ? `${stepErrors.length} source issue${stepErrors.length === 1 ? "" : "s"} kept this run partial.` : ""}
              </p>
              {jobError ? (
                <p className="notice notice-error" role="alert" style={{ margin: 0 }}>{jobError}</p>
              ) : null}
              {stepErrors.slice(0, 3).map((message, index) => (
                <p key={`${message}-${index}`} className="notice notice-info" style={{ margin: 0 }}>{message}</p>
              ))}
            </div>
          </div>
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader title="Results" description={`${total} persisted opportunit${total === 1 ? "y" : "ies"}`} />
        <PanelBody>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void applyFilters();
            }}
            style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem", alignItems: "end" }}
          >
            <label className="field" style={{ flex: "1 1 14rem" }}>
              <span className="field-label">Search</span>
              <input className="field-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Title or organization" maxLength={100} />
            </label>
            <label className="field">
              <span className="field-label">Priority</span>
              <select className="field-input" value={priority} onChange={(event) => setPriority(event.target.value)}>
                <option value="">All</option>
                <option value="High">High</option>
                <option value="Review">Review</option>
                <option value="Low">Low</option>
                <option value="Disqualified">Disqualified</option>
              </select>
            </label>
            <label className="field">
              <span className="field-label">Status</span>
              <select className="field-input" value={stage} onChange={(event) => setStage(event.target.value)}>
                <option value="">All</option>
                <option value="new">New</option>
                <option value="saved">Saved</option>
                <option value="dismissed">Dismissed</option>
              </select>
            </label>
            <button type="submit" className="btn btn-secondary">Apply filters</button>
          </form>

          {loading ? <p role="status">Loading results…</p> : null}
          {!loading && items.length === 0 ? (
            <EmptyState
              title={run ? "No matching opportunities" : "No scan has run yet"}
              description={
                run
                  ? run.status === "partial"
                    ? "The sources that ran returned no matching opportunities. Review the source issues above."
                    : "The completed scan returned no matching opportunities from the selected sources."
                  : "Confirm your Career preferences and verified providers, then start a scan."
              }
            />
          ) : null}

          <div className="stack" style={{ gap: "0.75rem" }}>
            {items.map((item) => (
              <article key={item.id} className="panel" style={{ padding: "1rem" }}>
                <div className="row-between" style={{ alignItems: "flex-start", gap: "1rem" }}>
                  <div className="stack-sm" style={{ minWidth: 0 }}>
                    <h3 style={{ margin: 0 }}>{item.title}</h3>
                    <p className="small muted" style={{ margin: 0 }}>
                      {[item.organization, item.location, item.workMode].filter(Boolean).join(" · ") || "Organization and location not provided"}
                    </p>
                    <p className="small" style={{ margin: 0 }}>
                      Career · {item.provider} · {stageLabel(item.stage)} · availability {item.availability}
                    </p>
                    <p className="small muted" style={{ margin: 0 }}>
                      {typeof item.score?.score === "number"
                        ? `Score ${Math.round(item.score.score)} / 100`
                        : "Score not available"}
                      {" · "}
                      {typeof item.score?.coverage === "number"
                        ? `${Math.round(item.score.coverage * 100)}% evidence coverage`
                        : "coverage unknown"}
                      {" · published "}
                      {item.publishedAt ? new Date(item.publishedAt).toLocaleDateString() : "date unknown"}
                      {" · first seen "}
                      {new Date(item.firstSeenAt).toLocaleDateString()}
                    </p>
                  </div>
                  <StatusBadge tone={toneFor(item.priority)}>{item.priority ?? "Unscored"}</StatusBadge>
                </div>
                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.75rem" }}>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void openDetail(item.id)}>View evidence</button>
                  <a className="btn btn-ghost btn-sm" href={item.url} target="_blank" rel="noreferrer noopener">Open source</a>
                  {item.stage !== "saved" ? (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void changeStage(item, "saved")}>Save</button>
                  ) : null}
                  {item.stage !== "dismissed" ? (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void changeStage(item, "dismissed")}>Dismiss</button>
                  ) : null}
                  {item.stage !== "new" ? (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void changeStage(item, "new")}>Move to new</button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
          {nextCursor ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() =>
                void loadOpportunities({ priority, stage, query, cursor: nextCursor, append: true }).catch((caught) =>
                  setError(caught instanceof Error ? caught.message : "More results could not be loaded."),
                )
              }
            >
              Load more
            </button>
          ) : null}
        </PanelBody>
      </Panel>

      {selected ? (
        <Panel>
          <PanelHeader
            title={selected.title}
            description={selected.organization ?? "Evidence and assessment"}
            action={<button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(null)}>Close</button>}
          />
          <PanelBody>
            <div className="stack">
              <p style={{ margin: 0 }}>{selected.description ?? "The source did not include a description."}</p>
              {selected.priority ? <StatusBadge tone={toneFor(selected.priority)}>{selected.priority}</StatusBadge> : null}
              {selected.assessments[0]?.assessment.explanation ? (
                <p style={{ margin: 0 }}>{selected.assessments[0].assessment.explanation}</p>
              ) : null}
              {selected.nextAction ? <p className="small muted" style={{ margin: 0 }}>Next action: {selected.nextAction}</p> : null}
              <div className="stack-sm">
                {selected.assessments[0]?.assessment.dimensions?.map((dimension) => (
                  <p key={dimension.name} className="small" style={{ margin: 0 }}>
                    <strong>{dimension.name}</strong>: {dimension.score === null ? "unknown" : `${Math.round(dimension.score * 100)}%`} · {dimension.explanation}
                  </p>
                ))}
              </div>
              <h3>Source observations</h3>
              {selected.observations.map((observation) => (
                <div key={observation.id} className="notice notice-info">
                  <p style={{ margin: 0 }}>{observation.excerpt}</p>
                  <p className="small" style={{ margin: 0 }}>
                    {observation.provider} · {observation.verificationStatus} · observed {new Date(observation.observedAt).toLocaleString()}
                  </p>
                  <a href={observation.sourceUrl} target="_blank" rel="noreferrer noopener">Open original source</a>
                  {observation.applicationUrl ? (
                    <>
                      {" · "}
                      <a href={observation.applicationUrl} target="_blank" rel="noreferrer noopener">Application page</a>
                    </>
                  ) : null}
                </div>
              ))}
            </div>
          </PanelBody>
        </Panel>
      ) : null}
    </div>
  );
}
