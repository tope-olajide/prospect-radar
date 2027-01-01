"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, History, NotebookPen } from "lucide-react";
import { formatDate, formatDateTime, titleCase } from "@/lib/workspace-format";
import {
  PIPELINE_CLOSED_STAGES,
  PIPELINE_STAGE_LABELS,
  PIPELINE_STAGES,
  type PipelineRecord,
  type PipelineStageEvent,
  type PipelineTrackType,
} from "@/modules/pipeline/schema";

const TRACK_LABELS: Record<PipelineTrackType, string> = {
  career: "Career",
  client: "Client acquisition",
  project: "Project",
};

function label(stage: string): string {
  return PIPELINE_STAGE_LABELS[stage] ?? titleCase(stage);
}

async function csrfToken(): Promise<string | null> {
  const response = await fetch("/api/auth/csrf", { cache: "no-store" });
  if (!response.ok) return null;
  const data = (await response.json()) as { csrfToken?: unknown };
  return typeof data.csrfToken === "string" ? data.csrfToken : null;
}

function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export function PipelineBoard({
  initialRecords,
  initialTrack,
}: {
  initialRecords: PipelineRecord[];
  initialTrack: PipelineTrackType;
}) {
  const router = useRouter();
  const [records, setRecords] = useState(initialRecords);
  const [track, setTrack] = useState<PipelineTrackType>(initialTrack);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [events, setEvents] = useState<PipelineStageEvent[]>([]);
  const [notes, setNotes] = useState("");
  const [nextAction, setNextAction] = useState("");
  const [dueAt, setDueAt] = useState("");

  const visible = useMemo(
    () => records.filter((record) => record.trackType === track),
    [records, track],
  );
  const selected = records.find((record) => record.opportunityId === selectedId) ?? null;

  const loadEvents = useCallback(async (opportunityId: string) => {
    const response = await fetch(`/api/opportunities/${opportunityId}/pipeline`, {
      cache: "no-store",
    });
    if (!response.ok) return;
    const data = (await response.json()) as {
      record?: PipelineRecord;
      events?: PipelineStageEvent[];
    };
    setEvents(data.events ?? []);
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setEvents([]);
      return;
    }
    const chosen = records.find((record) => record.opportunityId === selectedId);
    if (!chosen) return;
    setNotes(chosen.notes);
    setNextAction(chosen.nextAction ?? "");
    setDueAt(toLocalInput(chosen.nextActionDueAt));
    void loadEvents(selectedId);
  }, [selectedId, records, loadEvents]);

  async function move(record: PipelineRecord, stage: string) {
    if (busy || stage === record.stage) return;
    if (
      PIPELINE_CLOSED_STAGES.has(stage) &&
      !window.confirm(`Mark “${record.title}” as ${label(stage)}?`)
    ) {
      return;
    }
    setBusy(`stage:${record.opportunityId}`);
    setError("");
    setNotice("");
    try {
      const token = await csrfToken();
      if (!token) {
        setError("Your session form expired. Reload the page and try again.");
        return;
      }
      const response = await fetch(`/api/opportunities/${record.opportunityId}/pipeline`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
        body: JSON.stringify({ stage }),
      });
      const data = (await response.json().catch(() => null)) as {
        record?: PipelineRecord;
        error?: unknown;
      } | null;
      if (!response.ok || !data?.record) {
        setError(
          typeof data?.error === "string"
            ? data.error
            : "The stage could not be changed. Nothing was updated.",
        );
        return;
      }
      setRecords((current) =>
        current.map((item) =>
          item.opportunityId === record.opportunityId ? data.record! : item,
        ),
      );
      setNotice(`Moved to ${label(stage)}.`);
      if (selectedId === record.opportunityId) void loadEvents(record.opportunityId);
      router.refresh();
    } catch {
      setError("Prospect Radar could not be reached. Nothing was changed.");
    } finally {
      setBusy("");
    }
  }

  async function saveDetail() {
    if (!selected || busy) return;
    setBusy("details");
    setError("");
    setNotice("");
    try {
      const token = await csrfToken();
      if (!token) {
        setError("Your session form expired. Reload the page and try again.");
        return;
      }
      const response = await fetch(`/api/opportunities/${selected.opportunityId}/pipeline`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
        body: JSON.stringify({
          notes,
          nextAction: nextAction.trim() || null,
          nextActionDueAt: dueAt ? new Date(dueAt).toISOString() : null,
        }),
      });
      const data = (await response.json().catch(() => null)) as {
        record?: PipelineRecord;
        error?: unknown;
      } | null;
      if (!response.ok || !data?.record) {
        setError(
          typeof data?.error === "string"
            ? data.error
            : "The notes could not be saved. Nothing was updated.",
        );
        return;
      }
      setRecords((current) =>
        current.map((item) =>
          item.opportunityId === selected.opportunityId ? data.record! : item,
        ),
      );
      setNotice("Notes and next action saved.");
      router.refresh();
    } catch {
      setError("Prospect Radar could not be reached. Nothing was changed.");
    } finally {
      setBusy("");
    }
  }

  const stages = PIPELINE_STAGES[track];
  const openStages = stages.filter((stage) => !PIPELINE_CLOSED_STAGES.has(stage));
  const outcomes = stages.filter((stage) => PIPELINE_CLOSED_STAGES.has(stage));

  return (
    <div className="stack">
      <div className="fd-radar-tabs" role="tablist" aria-label="Pipeline type">
        {(Object.keys(TRACK_LABELS) as PipelineTrackType[]).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={track === value}
            className="fd-radar-tab"
            onClick={() => { setTrack(value); setSelectedId(null); }}
          >
            {TRACK_LABELS[value]}
            <span className="fd-tab-count">
              {records.filter((record) => record.trackType === value).length}
            </span>
          </button>
        ))}
      </div>

      {error ? <p className="form-error" role="alert">{error}</p> : null}
      {notice ? <p className="muted" role="status">{notice}</p> : null}

      {visible.length === 0 ? (
        <section className="panel">
          <div className="panel-body empty-state pg-empty">
            <h2>No saved {TRACK_LABELS[track].toLowerCase()} opportunities yet</h2>
            <p>
              When you find something worth pursuing on Radar, choose Save. It will
              appear here with the stages that fit this kind of opportunity.
            </p>
            <Link className="btn btn-primary" href="/workspace/radar">Find opportunities</Link>
          </div>
        </section>
      ) : (
        <>
          <div className="fd-pipeline-board pg-pipeline-board" role="list">
            {openStages.map((stage) => {
              const items = visible.filter((record) => record.stage === stage);
              return (
                <section className="fd-pipeline-column pg-pipeline-column" key={stage} aria-labelledby={`pipeline-${stage}`}>
                  <header className="fd-pipeline-column-head">
                    <h2 id={`pipeline-${stage}`}>{label(stage)}</h2>
                    <span>{items.length}</span>
                  </header>
                  <div className="fd-pipeline-column-body">
                    {items.length === 0 ? (
                      <p className="fd-pipeline-column-empty">Nothing here yet.</p>
                    ) : (
                      items.map((record) => (
                        <PipelineCard
                          key={record.id}
                          record={record}
                          stages={stages}
                          busy={busy === `stage:${record.opportunityId}`}
                          onMove={move}
                          onSelect={() => setSelectedId(record.opportunityId)}
                        />
                      ))
                    )}
                  </div>
                </section>
              );
            })}
          </div>

          <section className="panel" aria-labelledby="pipeline-outcomes-heading">
            <div className="panel-header">
              <div>
                <p className="eyebrow">Outcomes</p>
                <h2 id="pipeline-outcomes-heading">Closed pursuits</h2>
              </div>
              <span className="badge">{visible.filter((record) => PIPELINE_CLOSED_STAGES.has(record.stage)).length}</span>
            </div>
            <div className="panel-body">
              {visible.filter((record) => PIPELINE_CLOSED_STAGES.has(record.stage)).length === 0 ? (
                <p className="muted">No pursuits have been closed in this track yet.</p>
              ) : (
                <div className="fd-table-wrap">
                  <table className="fd-table">
                    <thead>
                      <tr><th>Opportunity</th><th>Outcome</th><th>Updated</th><th><span className="sr-only">Open</span></th></tr>
                    </thead>
                    <tbody>
                      {visible
                        .filter((record) => PIPELINE_CLOSED_STAGES.has(record.stage))
                        .map((record) => (
                          <tr key={record.id}>
                            <td>
                              <strong>{record.title}</strong>
                              <div className="muted small">{record.organization ?? "Independent"}</div>
                            </td>
                            <td>
                              <select
                                aria-label={`Outcome for ${record.title}`}
                                value={record.stage}
                                disabled={busy !== ""}
                                onChange={(event) => void move(record, event.target.value)}
                              >
                                {outcomes.map((value) => <option key={value} value={value}>{label(value)}</option>)}
                              </select>
                            </td>
                            <td>{formatDate(record.updatedAt)}</td>
                            <td>
                              <button type="button" className="btn" onClick={() => setSelectedId(record.opportunityId)}>
                                Details
                              </button>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </>
      )}

      {selected ? (
        <section className="panel" aria-labelledby="pipeline-detail-heading">
          <div className="panel-header">
            <div>
              <p className="eyebrow">Pursuit details</p>
              <h2 id="pipeline-detail-heading">{selected.title}</h2>
              <p className="muted small">
                {selected.organization ?? "Independent"} · {TRACK_LABELS[selected.trackType]}
              </p>
            </div>
            <div className="row">
              <Link className="btn" href={`/workspace/opportunities/${selected.opportunityId}`}>
                Open opportunity <ArrowUpRight size={14} aria-hidden="true" />
              </Link>
              <button type="button" className="btn" onClick={() => setSelectedId(null)}>Close</button>
            </div>
          </div>
          <div className="panel-body stack">
            <div className="fd-page-actions">
              <Link className="btn btn-primary" href={`/workspace/preparation?opportunity=${selected.opportunityId}`}>
                <NotebookPen size={15} aria-hidden="true" />
                Prepare a document
              </Link>
              <Link className="btn" href={`/workspace/opportunities/${selected.opportunityId}`}>View match details</Link>
            </div>
            <label className="fd-control">
              <span>Notes</span>
              <textarea
                rows={4}
                value={notes}
                maxLength={10000}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="What have you learned? Who have you spoken to? What matters for this pursuit?"
              />
            </label>
            <div className="pg-filter-pair">
              <label className="fd-control">
                <span>Next action</span>
                <input
                  value={nextAction}
                  maxLength={2000}
                  onChange={(event) => setNextAction(event.target.value)}
                  placeholder="e.g. Send the tailored proposal"
                />
              </label>
              <label className="fd-control">
                <span>Due</span>
                <input
                  type="datetime-local"
                  value={dueAt}
                  onChange={(event) => setDueAt(event.target.value)}
                />
              </label>
            </div>
            <div className="row">
              <button className="btn btn-primary" type="button" disabled={busy !== ""} onClick={() => void saveDetail()}>
                {busy === "details" ? "Saving..." : "Save notes"}
              </button>
              {selected.nextAction ? (
                <span className="muted small">
                  Current next action: {selected.nextAction}
                  {selected.nextActionDueAt ? ` · due ${formatDateTime(selected.nextActionDueAt)}` : ""}
                </span>
              ) : null}
            </div>
            <div>
              <h3 className="field-label"><History size={15} aria-hidden="true" /> Stage history</h3>
              {events.length === 0 ? (
                <p className="muted small">No stage changes recorded yet.</p>
              ) : (
                <ul className="plain-list">
                  {events.map((event) => (
                    <li key={event.id} className="muted small">
                      {formatDateTime(event.createdAt)} · {event.fromStage ? `${label(event.fromStage)} → ` : ""}{label(event.toStage)}
                      {event.note ? ` · ${event.note}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function PipelineCard({
  record,
  stages,
  busy,
  onMove,
  onSelect,
}: {
  record: PipelineRecord;
  stages: readonly string[];
  busy: boolean;
  onMove: (record: PipelineRecord, stage: string) => void;
  onSelect: () => void;
}) {
  return (
    <article className="fd-pipeline-card pg-pipeline-card" role="listitem">
      <div className="fd-pipeline-card-head">
        <Link className="fd-opportunity-link" href={`/workspace/opportunities/${record.opportunityId}`}>
          {record.title}
        </Link>
        <span className="muted small">{record.organization ?? "Independent"}</span>
      </div>
      {record.nextAction ? (
        <p className="muted small">
          Next: {record.nextAction}
          {record.nextActionDueAt ? ` · ${formatDate(record.nextActionDueAt)}` : ""}
        </p>
      ) : null}
      <div className="fd-pipeline-card-controls">
        <label className="fd-control">
          <span>Stage</span>
          <select
            value={record.stage}
            disabled={busy}
            aria-label={`Stage for ${record.title}`}
            onChange={(event) => onMove(record, event.target.value)}
          >
            {stages.map((value) => <option key={value} value={value}>{label(value)}</option>)}
          </select>
        </label>
        <button type="button" className="btn" onClick={onSelect}>Details</button>
      </div>
      {busy ? <span className="muted small">Saving...</span> : null}
    </article>
  );
}
