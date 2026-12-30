"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Dialog, StatusBadge } from "@/components/ui";
import { mutateJson, readJson, ApiRequestError } from "@/lib/client-api";

type AgentStep = { stepKey: string; name: string; status: string; error: string | null };
type AgentRun = {
  id: string;
  status: string;
  statusDetail: string | null;
  plan: {
    purpose: string;
    requiresApproval: boolean;
    steps: Array<{ tool: string; args: Record<string, unknown> }>;
  };
  steps: AgentStep[];
  jobId: string | null;
};
type Track = { type: string; active: string | boolean };

const ACTIVE = ["pending_review", "queued", "running", "paused"];

export function AskPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [instruction, setInstruction] = useState("");
  const [run, setRun] = useState<AgentRun | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    readJson<{ tracks: Track[] }>("/api/profile")
      .then((data) => {
        setTracks(data.tracks);
        setSelected(
          data.tracks
            .filter((track) => track.active === true || track.active === "1" || track.active === "true")
            .map((track) => track.type),
        );
      })
      .catch(() => setError("Active tracks could not be loaded."));
  }, [open]);

  useEffect(() => {
    if (!run || !ACTIVE.includes(run.status)) return;
    const timer = setInterval(() => {
      readJson<{ run: AgentRun }>(`/api/runs/${run.id}`)
        .then((data) => setRun(data.run))
        .catch(() => undefined);
    }, 1200);
    return () => clearInterval(timer);
  }, [run]);

  const control = async (action: string) => {
    if (!run) return;
    setBusy(true);
    setError("");
    try {
      const data = await mutateJson<{ run: AgentRun }>(`/api/runs/${run.id}/control`, "POST", { action });
      setRun(data.run);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : "The run could not be updated.");
    } finally {
      setBusy(false);
    }
  };

  const createPlan = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const data = await mutateJson<{ run: AgentRun }>("/api/runs", "POST", {
        trackIds: selected,
        instruction,
        budget: { maxSteps: 6, maxMs: 60_000, maxCredits: 0 },
      });
      setRun(data.run);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : "The plan could not be created.");
    } finally {
      setBusy(false);
    }
  }, [instruction, selected]);

  return (
    <Dialog open={open} title="Ask Prospect Radar" onClose={onClose}>
      <div className="stack-sm">
        <p className="small muted">
          Plans are built from trusted workspace data. Nothing runs until you approve the proposed steps.
        </p>
        {error ? <p className="field-error" role="alert">{error}</p> : null}
        {!run ? (
          <>
            <fieldset>
              <legend className="small">Active tracks</legend>
              <div className="row">
                {tracks.map((track) => {
                  const active = track.active === true || track.active === "1" || track.active === "true";
                  return (
                    <label key={track.type} className="small">
                      <input
                        type="checkbox"
                        checked={selected.includes(track.type)}
                        disabled={!active}
                        onChange={(event) =>
                          setSelected((current) =>
                            event.target.checked
                              ? [...current, track.type]
                              : current.filter((item) => item !== track.type),
                          )
                        }
                      />{" "}
                      {track.type}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <label className="field">
              <span>Optional instruction</span>
              <textarea
                value={instruction}
                maxLength={1000}
                rows={3}
                placeholder="Review the current pipeline and show useful next steps."
                onChange={(event) => setInstruction(event.target.value)}
              />
            </label>
            <div className="row">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void createPlan()}>
                {busy ? "Building plan…" : "Build plan"}
              </button>
              <button type="button" className="btn btn-ghost" onClick={onClose}>Close</button>
            </div>
          </>
        ) : (
          <>
            <div className="row-between">
              <strong>{run.plan.purpose || "Workspace review"}</strong>
              <StatusBadge tone={run.status === "completed" ? "cyan" : run.status.includes("fail") ? "rose" : "neutral"}>
                {run.status.replaceAll("_", " ")}
              </StatusBadge>
            </div>
            <ol className="small">
              {run.plan.steps.map((step, index) => {
                const progress = run.steps.find((item) => item.stepKey === `step-${index + 1}`);
                return (
                  <li key={`${step.tool}-${index}`}>
                    {step.tool}
                    {progress ? ` · ${progress.status}` : ""}
                    {progress?.error ? ` · ${progress.error}` : ""}
                  </li>
                );
              })}
            </ol>
            {run.statusDetail ? <p className="small muted">{run.statusDetail}</p> : null}
            <div className="row">
              {run.status === "pending_review" ? (
                <>
                  <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void control("approve")}>
                    Approve plan
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void control("reject")}>
                    Reject plan
                  </button>
                </>
              ) : null}
              {run.status === "queued" || run.status === "running" ? (
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void control("pause")}>
                  Pause run
                </button>
              ) : null}
              {run.status === "paused" ? (
                <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void control("resume")}>
                  Resume run
                </button>
              ) : null}
              {run.status === "failed" || run.status === "cancelled" || run.status === "completed_with_errors" ? (
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void control("retry")}>
                  Retry run
                </button>
              ) : null}
              {run.jobId ? <Link href={`/workspace/agent?run=${run.id}`} onClick={onClose}>View run details</Link> : null}
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
