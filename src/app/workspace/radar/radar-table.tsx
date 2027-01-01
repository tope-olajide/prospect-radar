"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Check, Search, X } from "lucide-react";
import type { WorkspaceOpportunitySummary } from "@/modules/workspace/postgres";
import { formatDate, scoreLabel, titleCase } from "@/lib/workspace-format";
import { matchLabel } from "@/modules/discovery/scoring";

type Tab = "all" | "fit" | "pipeline";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "all", label: "All opportunities" },
  { id: "fit", label: "Strong matches" },
  { id: "pipeline", label: "In my pipeline" },
];

const TRACK_LABELS: Record<string, string> = {
  career: "Career",
  job: "Career",
  employment: "Career",
  client: "Client acquisition",
  client_acquisition: "Client acquisition",
  project: "Project",
};

async function csrfToken(): Promise<string | null> {
  const response = await fetch("/api/auth/csrf", { cache: "no-store" });
  if (!response.ok) return null;
  const data = (await response.json()) as { csrfToken?: unknown };
  return typeof data.csrfToken === "string" ? data.csrfToken : null;
}

export function RadarTable({ opportunities }: { opportunities: WorkspaceOpportunitySummary[] }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [track, setTrack] = useState("all");
  const [sort, setSort] = useState("fit");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const tracks = useMemo(
    () => [...new Set(opportunities.map((item) => item.type))].sort(),
    [opportunities],
  );

  const counts = useMemo<Record<Tab, number>>(
    () => ({
      all: opportunities.length,
      fit: opportunities.filter((item) => item.potentialFit).length,
      pipeline: opportunities.filter((item) => item.pipelineStage !== null).length,
    }),
    [opportunities],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return opportunities
      .filter((item) => {
        if (tab === "fit" && !item.potentialFit) return false;
        if (tab === "pipeline" && item.pipelineStage === null) return false;
        if (track !== "all" && item.type !== track) return false;
        if (!needle) return true;
        return [item.title, item.organization, item.source, item.location, item.explanation]
          .filter(Boolean)
          .some((value) => value!.toLowerCase().includes(needle));
      })
      .sort((a, b) => {
        if (sort === "deadline") {
          if (!a.deadlineAt && !b.deadlineAt) return 0;
          if (!a.deadlineAt) return 1;
          if (!b.deadlineAt) return -1;
          return a.deadlineAt.localeCompare(b.deadlineAt);
        }
        if (sort === "newest") return b.createdAt.localeCompare(a.createdAt);
        return (b.score ?? -1) - (a.score ?? -1);
      });
  }, [opportunities, query, sort, tab, track]);

  async function updateOpportunity(id: string, action: "save" | "dismiss") {
    if (busy) return;
    setBusy(`${id}:${action}`);
    setError("");
    try {
      const token = await csrfToken();
      if (!token) {
        setError("Your session form expired. Reload the page and try again.");
        return;
      }
      const response = await fetch(
        action === "save"
          ? `/api/opportunities/${id}/pipeline`
          : `/api/opportunities/${id}/dismiss`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
        },
      );
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
        setError(
          typeof data?.error === "string"
            ? data.error
            : action === "save"
              ? "This opportunity could not be saved."
              : "This opportunity could not be dismissed.",
        );
        return;
      }
      router.refresh();
    } catch {
      setError("Prospect Radar could not be reached. Nothing was changed.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="fd-table-card">
      <div className="pg-table-controls">
        <div className="fd-search-box">
          <Search size={16} aria-hidden="true" />
          <input
            aria-label="Search opportunities"
            placeholder="Search title, organisation, source or location"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="pg-filter-pair">
          <label className="fd-control">
            <span>Opportunity type</span>
            <select value={track} onChange={(event) => setTrack(event.target.value)}>
              <option value="all">All types</option>
              {tracks.map((value) => (
                <option key={value} value={value}>{TRACK_LABELS[value] ?? titleCase(value)}</option>
              ))}
            </select>
          </label>
          <label className="fd-control">
            <span>Sort by</span>
            <select value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="fit">Best match</option>
              <option value="newest">Newest</option>
              <option value="deadline">Nearest deadline</option>
            </select>
          </label>
        </div>
      </div>

      <div className="fd-radar-tabs" role="tablist" aria-label="Opportunity filters">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className="fd-radar-tab"
            onClick={() => setTab(item.id)}
          >
            {item.label}
            <span className="fd-tab-count">{counts[item.id]}</span>
          </button>
        ))}
      </div>

      <div className="pg-result-line">
        <span><strong>{filtered.length}</strong> {filtered.length === 1 ? "opportunity" : "opportunities"}</span>
        {query || track !== "all" ? (
          <button
            type="button"
            className="fd-link-button"
            onClick={() => { setQuery(""); setTrack("all"); setTab("all"); }}
          >
            Clear filters
          </button>
        ) : null}
      </div>

      {error ? <p className="form-error" role="alert">{error}</p> : null}

      {filtered.length === 0 ? (
        <div className="empty-state pg-empty" role="status">
          <Search size={20} aria-hidden="true" />
          <strong>No opportunities match these filters.</strong>
          <p>Try a broader search or clear the filters to see the full radar.</p>
        </div>
      ) : (
        <div className="fd-table-wrap">
          <table className="fd-table">
            <thead>
              <tr>
                <th>Opportunity</th>
                <th>Type</th>
                <th>Match</th>
                <th>Tracking</th>
                <th>Last seen</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => (
                <tr key={item.id}>
                  <td>
                    <Link className="fd-opportunity-link" href={`/workspace/opportunities/${item.id}`}>
                      {item.title}
                    </Link>
                    <div className="fd-opportunity-meta">
                      <span>{item.organization ?? "Independent"}</span>
                      <span>{[item.location, item.workMode ? titleCase(item.workMode) : null].filter(Boolean).join(" · ") || item.source}</span>
                    </div>
                    <div className="fd-opportunity-meta">
                      <a href={item.url} target="_blank" rel="noreferrer">
                        View original source <ArrowUpRight size={12} aria-hidden="true" />
                      </a>
                    </div>
                  </td>
                  <td>{TRACK_LABELS[item.type] ?? titleCase(item.type)}</td>
                  <td>
                    <span className="badge">{matchLabel(item.score)}</span>
                    <div className="muted small">
                      {item.score === null
                        ? "No keyword match score yet"
                        : `${scoreLabel(item.score)} / 100 · keyword screen`}
                    </div>
                    {item.explanation ? (
                      <div className="muted small">{item.explanation}</div>
                    ) : (
                      <div className="muted small">No match explanation has been recorded yet.</div>
                    )}
                  </td>
                  <td>
                    {item.pipelineStage ? (
                      <Link className="badge" href={`/workspace/pipeline?type=${item.type}`}>
                        {titleCase(item.pipelineStage)}
                      </Link>
                    ) : (
                      <span className="muted small">Not pursuing yet</span>
                    )}
                  </td>
                  <td>{formatDate(item.updatedAt)}</td>
                  <td>
                    <div className="row">
                      {item.pipelineStage ? (
                        <Link className="btn btn-primary" href="/workspace/pipeline">In pipeline</Link>
                      ) : (
                        <button
                          className="btn btn-primary"
                          type="button"
                          disabled={busy !== ""}
                          onClick={() => void updateOpportunity(item.id, "save")}
                        >
                          <Check size={15} aria-hidden="true" />
                          {busy === `${item.id}:save` ? "Saving..." : "Save"}
                        </button>
                      )}
                      <button
                        className="btn"
                        type="button"
                        disabled={busy !== ""}
                        aria-label={`Dismiss ${item.title}`}
                        onClick={() => void updateOpportunity(item.id, "dismiss")}
                      >
                        <X size={15} aria-hidden="true" />
                        {busy === `${item.id}:dismiss` ? "Dismissing..." : "Dismiss"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
