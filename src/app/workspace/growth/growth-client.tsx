"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { EmptyState, Panel, PanelBody, PanelHeader, StatusBadge } from "@/components/ui";
import { ApiRequestError, readJson } from "@/lib/client-api";

interface ReportSkill {
  skill: string;
  count: number;
  sampleSize: number;
  opportunities: Array<{ id: string; title: string; url: string }>;
  evidenceGap: boolean;
  preliminary: boolean;
  weeks: Array<{ week: string; count: number }>;
}

interface ReportComparison {
  key: string;
  source: string;
  trackType: string;
  opportunities: number;
  qualified: number;
  confirmedOutcomes: number;
}

interface GrowthReport {
  range: { from: string; to: string; track: string | null };
  labels: { fixture: string; unverified: string; liveVerified: string; empty: string };
  summary: {
    observedOpportunities: number;
    requestedSkills: number;
    recurringSkills: number;
    qualified: number;
    confirmedOutcomes: number;
    wins: number;
    income: Array<{ currency: string; amountCents: number; count: number }>;
    hasEnoughData: boolean;
  };
  skills: ReportSkill[];
  sources: ReportComparison[];
  tracks: ReportComparison[];
  outcomes: Array<{
    id: string;
    opportunityId: string;
    title: string;
    trackType: string;
    source: string;
    outcomeType: string;
    recordedAt: string;
    amountCents: number | null;
    currency: string | null;
  }>;
  insights: Array<{ kind: string; detail: string }>;
  preliminary: boolean;
}

function GrowthReportView({ report }: { report: GrowthReport }) {
  const maxSkill = Math.max(1, ...report.skills.map((skill) => skill.count));
  const maxSource = Math.max(
    1,
    ...report.sources.map((source) => source.opportunities + source.confirmedOutcomes),
  );
  const rangeQuery = `from=${encodeURIComponent(report.range.from)}&to=${encodeURIComponent(report.range.to)}${report.range.track ? `&track=${report.range.track}` : ""}`;
  return (
    <div className="page-stack fd-growth-report">
      {!report.summary.hasEnoughData ? (
        <EmptyState
          title="No reportable evidence in this range"
          description="Prospect Radar shows no invented numbers. Widen the dates or add confirmed outcomes to populate the report."
        />
      ) : null}
      <div className="fd-overview-metrics" role="list" aria-label="Growth summary">
        <Link role="listitem" className="fd-card fd-metric-tile" href={`/workspace/radar?${rangeQuery}`}>
          <span className="fd-metric-top">Observed opportunities</span>
          <strong className="tabular">{report.summary.observedOpportunities}</strong>
          <span className="fd-metric-foot">Open this range in Radar</span>
        </Link>
        <Link role="listitem" className="fd-card fd-metric-tile" href="#skills">
          <span className="fd-metric-top">Recurring requested skills</span>
          <strong className="tabular">{report.summary.recurringSkills}</strong>
          <span className="fd-metric-foot">Compare evidence gaps</span>
        </Link>
        <Link role="listitem" className="fd-card fd-metric-tile" href="#outcomes">
          <span className="fd-metric-top">Confirmed outcomes</span>
          <strong className="tabular">{report.summary.confirmedOutcomes}</strong>
          <span className="fd-metric-foot">Owner-confirmed records</span>
        </Link>
        <Link role="listitem" className="fd-card fd-metric-tile" href="#sources">
          <span className="fd-metric-top">Qualified records</span>
          <strong className="tabular">{report.summary.qualified}</strong>
          <span className="fd-metric-foot">Compare by source</span>
        </Link>
      </div>
      <p className="fd-muted-note">
        {report.preliminary ? "Preliminary: small sample or no confirmed outcomes yet. " : ""}
        Evidence labels: {report.labels.fixture} · {report.labels.unverified} · {report.labels.liveVerified}.
      </p>

      <Panel className="fd-growth-panel">
        <PanelHeader title="Requested skills" description="Repeated across observed opportunities; each bar is traceable to the linked evidence." />
        <PanelBody>
          <div id="skills" className="stack-sm">
            {report.skills.length === 0 ? (
              <p className="small muted">No recurring skills met the two-opportunity threshold in this range.</p>
            ) : (
              <>
                <div
                  role="img"
                  aria-label={`Requested skill frequency. ${report.skills.map((skill) => `${skill.skill}: ${skill.count} of ${skill.sampleSize} opportunities`).join("; ")}.`}
                  className="chart-list"
                >
                  {report.skills.map((skill) => (
                    <div key={skill.skill} className="chart-row">
                      <span className="small">{skill.skill}</span>
                      <span className="chart-track"><span className="chart-bar" style={{ width: `${(skill.count / maxSkill) * 100}%` }} /></span>
                      <span className="small tabular">{skill.count}</span>
                    </div>
                  ))}
                </div>
                <ul className="stack-sm fd-growth-skill-list">
                  {report.skills.map((skill) => (
                    <li key={skill.skill}>
                      <div className="row">
                        <strong>{skill.skill}</strong>
                        <StatusBadge tone={skill.evidenceGap ? "amber" : "cyan"}>
                          {skill.evidenceGap ? "Evidence gap" : "Evidence found"}
                        </StatusBadge>
                        {skill.preliminary ? <StatusBadge>Preliminary</StatusBadge> : null}
                      </div>
                      <p className="small muted">Sample: {skill.count} of {skill.sampleSize} observed opportunities.</p>
                      <ul className="small">
                        {skill.opportunities.map((opportunity) => (
                          <li key={opportunity.id}>
                            <Link href={`/workspace/radar?opportunity=${opportunity.id}`}>{opportunity.title}</Link>
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </PanelBody>
      </Panel>

      <Panel className="fd-growth-panel">
        <PanelHeader title="Sources and tracks" description="Observed opportunities and confirmed records; generated drafts and Box uploads never count as wins." />
        <PanelBody>
          <div id="sources" className="stack-sm">
            {report.sources.length === 0 ? (
              <p className="small muted">No source comparison is available in this range.</p>
            ) : (
              <>
                <div
                  role="img"
                  aria-label={`Source comparison. ${report.sources.map((source) => `${source.source}, ${source.trackType}: ${source.opportunities} opportunities, ${source.qualified} qualified, ${source.confirmedOutcomes} confirmed outcomes`).join("; ")}.`}
                  className="chart-list"
                >
                  {report.sources.map((source) => (
                    <div key={source.key} className="chart-row">
                      <span className="small">{source.source} · {source.trackType}</span>
                      <span className="chart-track"><span className="chart-bar" style={{ width: `${((source.opportunities + source.confirmedOutcomes) / maxSource) * 100}%` }} /></span>
                      <span className="small tabular">{source.opportunities}/{source.confirmedOutcomes}</span>
                    </div>
                  ))}
                </div>
                <div className="fd-table-wrap fd-growth-table-wrap">
                  <table className="fd-table fd-growth-table">
                    <thead><tr><th>Source</th><th>Track</th><th>Observed</th><th>Qualified</th><th>Confirmed</th></tr></thead>
                    <tbody>
                      {report.sources.map((source) => (
                        <tr key={source.key}>
                          <td><Link href={`/workspace/radar?source=${encodeURIComponent(source.source)}`}>{source.source}</Link></td>
                          <td>{source.trackType}</td>
                          <td className="tabular">{source.opportunities}</td>
                          <td className="tabular">{source.qualified}</td>
                          <td className="tabular">{source.confirmedOutcomes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </PanelBody>
      </Panel>

      <Panel className="fd-growth-panel">
        <PanelHeader title="Confirmed outcomes" description="Only owner-confirmed records appear here." />
        <PanelBody>
          <div id="outcomes" className="stack-sm">
            {report.outcomes.length === 0 ? (
              <p className="small muted">No confirmed outcomes in this date range.</p>
            ) : (
              <ul className="stack-sm">
                {report.outcomes.map((outcome) => (
                  <li key={outcome.id} className="row-between">
                    <div>
                      <Link href={`/workspace/radar?opportunity=${outcome.opportunityId}`}>{outcome.title}</Link>
                      <p className="small muted">{outcome.trackType} · {outcome.source} · {new Date(outcome.recordedAt).toLocaleDateString()}</p>
                    </div>
                    <div className="row">
                      {outcome.amountCents != null && outcome.currency ? (
                        <StatusBadge tone="cyan">{outcome.currency} {(outcome.amountCents / 100).toLocaleString()}</StatusBadge>
                      ) : null}
                      <StatusBadge>{outcome.outcomeType}</StatusBadge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {report.summary.income.length > 0 ? (
              <p className="small">Recorded income, kept separate by currency: {report.summary.income.map((income) => `${income.currency} ${(income.amountCents / 100).toLocaleString()} (${income.count})`).join(" · ")}</p>
            ) : null}
          </div>
        </PanelBody>
      </Panel>

      <Panel className="fd-growth-panel">
        <PanelHeader title="Suggested next evidence" description="Only shown when repeated requests support it." />
        <PanelBody>
          {report.insights.length === 0 ? (
            <p className="small muted">No evidence gap has enough support for a suggested action.</p>
          ) : (
            <ul className="stack-sm">
              {report.insights.map((insight, index) => (
                <li key={`${insight.kind}-${index}`}>{insight.detail}</li>
              ))}
            </ul>
          )}
        </PanelBody>
      </Panel>
    </div>
  );
}

export function GrowthClient() {
  const [report, setReport] = useState<GrowthReport | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [track, setTrack] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (track) params.set("track", track);
      const data = await readJson<{ report: GrowthReport }>(`/api/reports${params.size ? `?${params}` : ""}`);
      setReport(data.report);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : "The growth report could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [from, to, track]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="page-stack fd-growth">
      <header className="fd-card fd-module-hero">
        <div>
          <p className="eyebrow">Insights</p>
          <h1>Evidence, not vanity metrics.</h1>
          <p>
            See repeated requests, source performance, and owner-confirmed outcomes. Every chart stays tied to observed
            records; missing evidence is never replaced with a score.
          </p>
        </div>
        <Link href="/workspace/agent" className="btn btn-secondary">
          Review agent activity
        </Link>
      </header>
      <Panel className="fd-growth-filters">
        <PanelBody>
          <form
            className="fd-growth-filter-row"
            onSubmit={(event) => {
              event.preventDefault();
              void load();
            }}
          >
            <label className="field">
              <span className="field-label">From</span>
              <input className="field-input" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">To</span>
              <input className="field-input" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Track</span>
              <select className="field-input" value={track} onChange={(event) => setTrack(event.target.value)}>
                <option value="">All tracks</option>
                <option value="career">Career</option>
                <option value="client">Client</option>
                <option value="project">Project</option>
              </select>
            </label>
            <button type="submit" className="btn btn-primary">Apply range</button>
          </form>
        </PanelBody>
      </Panel>
      {error ? (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>Try again</button>
        </div>
      ) : null}
      {loading && !report ? (
        <p className="fd-muted-note" role="status">Loading growth report…</p>
      ) : report ? (
        <GrowthReportView report={report} />
      ) : null}
    </div>
  );
}
