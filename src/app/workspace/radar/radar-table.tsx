"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowUpRight, Search } from "lucide-react";
import type { WorkspaceOpportunitySummary } from "@/modules/workspace/postgres";
import { formatDate, scoreLabel, stageLabel } from "@/lib/workspace-format";

type Tab = "all" | "fit" | "active" | "saved";
const ACTIVE_STAGES = new Set([
  "qualified",
  "saved",
  "prepared",
  "applied",
  "contacted",
  "interview",
  "proposal",
  "negotiation",
]);

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "all", label: "All opportunities" },
  { id: "fit", label: "High fit" },
  { id: "active", label: "In active work" },
  { id: "saved", label: "Saved" },
];

export function RadarTable({ opportunities }: { opportunities: WorkspaceOpportunitySummary[] }) {
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState("all");
  const [sort, setSort] = useState("fit");

  const stages = useMemo(
    () => [...new Set(opportunities.map((item) => item.stage))].sort(),
    [opportunities],
  );

  const counts = useMemo<Record<Tab, number>>(
    () => ({
      all: opportunities.length,
      fit: opportunities.filter((item) => item.potentialFit).length,
      active: opportunities.filter((item) => ACTIVE_STAGES.has(item.stage)).length,
      saved: opportunities.filter((item) => item.stage === "saved").length,
    }),
    [opportunities],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return opportunities
      .filter((item) => {
        if (tab === "fit" && !item.potentialFit) return false;
        if (tab === "active" && !ACTIVE_STAGES.has(item.stage)) return false;
        if (tab === "saved" && item.stage !== "saved") return false;
        if (stage !== "all" && item.stage !== stage) return false;
        if (!needle) return true;
        return [item.title, item.organization, item.source, item.location]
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
  }, [opportunities, query, sort, stage, tab]);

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
            <span>Stage</span>
            <select value={stage} onChange={(event) => setStage(event.target.value)}>
              <option value="all">Every stage</option>
              {stages.map((value) => (
                <option key={value} value={value}>{stageLabel(value)}</option>
              ))}
            </select>
          </label>
          <label className="fd-control">
            <span>Sort by</span>
            <select value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="fit">Best fit</option>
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
        {query || stage !== "all" ? (
          <button
            type="button"
            className="fd-link-button"
            onClick={() => { setQuery(""); setStage("all"); setTab("all"); }}
          >
            Clear filters
          </button>
        ) : null}
      </div>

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
                <th>Source</th>
                <th>Fit</th>
                <th>Stage</th>
                <th>Last seen</th>
                <th><span className="sr-only">Open</span></th>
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
                      <span>{item.source}</span>
                    </div>
                  </td>
                  <td>{item.sourceCount} sources<br /><span className="muted small">{item.signalCount} signals</span></td>
                  <td>
                    <span className="badge">{item.potentialFit ? "Potential fit" : "Watching"}</span>
                    <div className="muted small">{scoreLabel(item.score)}</div>
                  </td>
                  <td>
                    <span className="badge">{stageLabel(item.stage)}</span>
                    {item.deadlineAt ? <div className="muted small">Due {formatDate(item.deadlineAt)}</div> : null}
                  </td>
                  <td>{formatDate(item.updatedAt)}</td>
                  <td>
                    <Link
                      className="fd-row-icon"
                      href={`/workspace/opportunities/${item.id}`}
                      aria-label={`Open ${item.title}`}
                    >
                      <ArrowUpRight size={16} aria-hidden="true" />
                    </Link>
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