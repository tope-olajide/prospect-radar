"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import type { WorkspaceOpportunitySummary } from "@/modules/workspace/postgres";
import { formatDate, scoreLabel, stageLabel } from "@/lib/workspace-format";

const BOARD: Array<{ id: string; label: string; stages: string[] }> = [
  { id: "radar", label: "On the radar", stages: ["new", "review"] },
  { id: "qualified", label: "Qualified", stages: ["qualified", "saved"] },
  { id: "preparing", label: "Preparing", stages: ["prepared"] },
  { id: "submitted", label: "Submitted", stages: ["applied"] },
  { id: "conversation", label: "In conversation", stages: ["contacted", "interview", "proposal", "negotiation"] },
  { id: "closed", label: "Closed", stages: ["won", "lost", "closed", "archived", "dismissed"] },
];

const STAGES = [
  ["new", "New"], ["review", "In review"], ["qualified", "Qualified"], ["saved", "Saved"],
  ["prepared", "Prepared"], ["applied", "Applied"], ["contacted", "Contacted"],
  ["interview", "Interview"], ["proposal", "Proposal"], ["negotiation", "Negotiation"],
  ["won", "Won"], ["lost", "Lost"], ["archived", "Archived"], ["dismissed", "Dismissed"],
];

async function csrfToken(): Promise<string | null> {
  const response = await fetch("/api/auth/csrf", { cache: "no-store" });
  if (!response.ok) return null;
  const data = (await response.json()) as { csrfToken?: unknown };
  return typeof data.csrfToken === "string" ? data.csrfToken : null;
}

export function PipelineBoard({ opportunities }: { opportunities: WorkspaceOpportunitySummary[] }) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function move(opportunityId: string, stage: string) {
    if (pendingId) return;
    setPendingId(opportunityId);
    setError("");
    try {
      const token = await csrfToken();
      if (!token) {
        setError("The form expired. Reload and try again.");
        return;
      }
      const response = await fetch(`/api/opportunities/${opportunityId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
        body: JSON.stringify({ stage }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
        setError(typeof data?.error === "string" ? data.error : "Unable to move this opportunity.");
        return;
      }
      router.refresh();
    } catch {
      setError("Unable to move this opportunity.");
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className="stack">
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="fd-pipeline-board pg-pipeline-board" role="list">
        {BOARD.map((column) => {
          const items = opportunities.filter((item) => column.stages.includes(item.stage));
          return (
            <section className="fd-pipeline-column pg-pipeline-column" key={column.id} aria-labelledby={`pipeline-${column.id}`}>
              <header className="fd-pipeline-column-head">
                <h2 id={`pipeline-${column.id}`}>{column.label}</h2>
                <span>{items.length}</span>
              </header>
              <div className="fd-pipeline-column-body">
                {items.length === 0 ? (
                  <p className="fd-pipeline-column-empty">No opportunities here.</p>
                ) : (
                  items.map((item) => (
                    <article className="fd-pipeline-card pg-pipeline-card" key={item.id}>
                      <div className="fd-pipeline-card-head">
                        <Link className="fd-opportunity-link" href={`/workspace/opportunities/${item.id}`}>
                          {item.title}
                        </Link>
                        <span className="muted small">{item.organization ?? "Independent"}</span>
                      </div>
                      <div className="pg-card-meta">
                        <span>{scoreLabel(item.score)} fit</span>
                        {item.deadlineAt ? <span>Due {formatDate(item.deadlineAt)}</span> : null}
                      </div>
                      <div className="fd-pipeline-card-controls">
                        <label className="fd-control">
                          <span>Stage</span>
                          <select
                            value={item.stage}
                            disabled={pendingId !== null}
                            onChange={(event) => void move(item.id, event.target.value)}
                            aria-label={`Stage for ${item.title}`}
                          >
                            {STAGES.map(([value, label]) => (
                              <option key={value} value={value}>{label}</option>
                            ))}
                          </select>
                        </label>
                        <Link className="fd-row-icon" href={`/workspace/opportunities/${item.id}`} aria-label={`Open ${item.title}`}>
                          <ArrowUpRight size={16} aria-hidden="true" />
                        </Link>
                      </div>
                      {pendingId === item.id ? <span className="muted small">Saving...</span> : null}
                    </article>
                  ))
                )}
              </div>
            </section>
          );
        })}
      </div>
      <p className="muted small">Stages are stored in PostgreSQL and survive reloads.</p>
    </div>
  );
}
