import Link from "next/link";
import {
  ArrowUpRight,
  BriefcaseBusiness,
  FileCheck2,
  Library,
  Radar,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import {
  documentLabel,
  formatCount,
  formatDate,
  formatDateTime,
  scoreLabel,
  stageLabel,
} from "@/lib/workspace-format";
import {
  getWorkspaceOverview,
  type WorkspaceOverview,
} from "@/modules/workspace/postgres";

export const dynamic = "force-dynamic";

function topOpportunity(overview: WorkspaceOverview) {
  return overview.opportunities[0] ?? null;
}

export default async function WorkspaceOverviewPage() {
  const session = await requireStagingPageSession();
  const overview = await getWorkspaceOverview(getPostgresStagingPool(), session);
  const featured = topOpportunity(overview);
  const pendingDocuments = overview.documents.slice(0, 3);

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Field desk · {formatDate(new Date().toISOString())}</p>
          <h1>Your desk, at a glance</h1>
          <p>
            One working view of the opportunities, evidence and decisions that need your
            judgement today.
          </p>
        </div>
        <div className="fd-page-actions">
          <Link className="btn btn-primary" href="/workspace/radar">
            <Radar size={16} aria-hidden="true" />
            Open radar
          </Link>
          <Link className="btn" href="/workspace/preparation">
            <FileCheck2 size={16} aria-hidden="true" />
            Review preparation
          </Link>
        </div>
      </header>

      <section aria-label="Workspace summary" className="pg-metrics">
        <Link className="panel metric-card" href="/workspace/radar">
          <span className="pg-metric-kicker">High-fit opportunities</span>
          <strong>{formatCount(overview.counts.highFitOpportunities)}</strong>
          <span className="muted small">Out of {formatCount(overview.counts.opportunities)} on the radar</span>
        </Link>
        <Link className="panel metric-card" href="/workspace/pipeline">
          <span className="pg-metric-kicker">Active opportunities</span>
          <strong>{formatCount(overview.counts.activeOpportunities)}</strong>
          <span className="muted small">Open across every track</span>
        </Link>
        <Link className="panel metric-card" href="/workspace/evidence">
          <span className="pg-metric-kicker">Evidence files</span>
          <strong>{formatCount(overview.counts.evidenceFiles)}</strong>
          <span className="muted small">{formatCount(overview.counts.confirmedFacts)} confirmed profile facts</span>
        </Link>
        <Link className="panel metric-card" href="/workspace/preparation">
          <span className="pg-metric-kicker">Waiting for approval</span>
          <strong>{formatCount(overview.counts.pendingDocuments)}</strong>
          <span className="muted small">Generated documents not sent</span>
        </Link>
      </section>

      <div className="overview-grid">
        <section className="panel" aria-labelledby="priority-opportunities-heading">
          <div className="panel-header">
            <div>
              <p className="eyebrow">Focus</p>
              <h2 id="priority-opportunities-heading">Priority opportunities</h2>
            </div>
            <Link className="fd-row-link" href="/workspace/radar">
              View all <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          </div>
          <div className="panel-body">
            {overview.opportunities.length === 0 ? (
              <div className="empty-state pg-empty">
                <Sparkles size={22} aria-hidden="true" />
                <strong>No opportunities yet</strong>
                <p>Your radar will fill this desk as discovery runs and findings are saved.</p>
                <Link className="btn" href="/workspace/radar">Open radar</Link>
              </div>
            ) : (
              <div className="pg-opportunity-list">
                {overview.opportunities.map((opportunity, index) => (
                  <Link
                    className="pg-opportunity-row"
                    key={opportunity.id}
                    href={`/workspace/opportunities/${opportunity.id}`}
                  >
                    <span className="pg-rank">{String(index + 1).padStart(2, "0")}</span>
                    <span className="pg-opportunity-main">
                      <strong>{opportunity.title}</strong>
                      <span className="muted small">
                        {opportunity.organization ?? "Independent"} · {opportunity.source}
                      </span>
                    </span>
                    <span className="badge">{stageLabel(opportunity.stage)}</span>
                    <span className="pg-opportunity-score">
                      <strong>{scoreLabel(opportunity.score)}</strong>
                      <span>fit</span>
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </section>

        <div className="pg-side-stack">
          <section className="panel" aria-labelledby="desk-signals-heading">
            <div className="panel-header">
              <div>
                <p className="eyebrow">Needs a decision</p>
                <h2 id="desk-signals-heading">On your desk</h2>
              </div>
            </div>
            <div className="panel-body pg-action-list">
              {pendingDocuments.length === 0 && overview.counts.openFlags === 0 ? (
                <div className="pg-quiet-state">
                  <ShieldAlert size={18} aria-hidden="true" />
                  <span>No unresolved reviews. The desk is clear.</span>
                </div>
              ) : null}
              {pendingDocuments.map((document) => (
                <Link className="pg-action-row" key={document.id} href="/workspace/approvals">
                  <span className="pg-action-icon"><FileCheck2 size={16} aria-hidden="true" /></span>
                  <span>
                    <strong>{documentLabel(document.type)} needs review</strong>
                    <span className="muted small">
                      {document.opportunityTitle ?? "Workspace document"} · revision {document.revision}
                    </span>
                  </span>
                  <ArrowUpRight size={14} aria-hidden="true" />
                </Link>
              ))}
              {overview.counts.openFlags > 0 ? (
                <Link className="pg-action-row" href="/workspace/evidence">
                  <span className="pg-action-icon"><ShieldAlert size={16} aria-hidden="true" /></span>
                  <span>
                    <strong>{formatCount(overview.counts.openFlags)} evidence review {overview.counts.openFlags === 1 ? "flag" : "flags"}</strong>
                    <span className="muted small">Check the source before you rely on it.</span>
                  </span>
                  <ArrowUpRight size={14} aria-hidden="true" />
                </Link>
              ) : null}
            </div>
          </section>

          <section className="panel" aria-labelledby="featured-opportunity-heading">
            <div className="panel-header">
              <div>
                <p className="eyebrow">Highest fit</p>
                <h2 id="featured-opportunity-heading">Lead opportunity</h2>
              </div>
            </div>
            <div className="panel-body">
              {featured ? (
                <div className="pg-featured-opportunity">
                  <div className="badge">{stageLabel(featured.stage)}</div>
                  <h3>{featured.title}</h3>
                  <p>{featured.organization ?? "Independent"} · {featured.source}</p>
                  <div className="pg-feature-meta">
                    <span><strong>{scoreLabel(featured.score)}</strong> fit score</span>
                    <span><strong>{formatCount(featured.sourceCount)}</strong> sources</span>
                  </div>
                  {featured.nextAction ? <p className="muted small">{featured.nextAction}</p> : null}
                  <Link
                    className="btn btn-primary"
                    href={`/workspace/opportunities/${featured.id}`}
                  >
                    Open opportunity
                  </Link>
                </div>
              ) : (
                <p className="muted">Qualified opportunities will appear here once your radar has some signal.</p>
              )}
            </div>
          </section>
        </div>
      </div>

      <div className="overview-grid">
        <section className="panel" aria-labelledby="profile-readiness-heading">
          <div className="panel-header">
            <div>
              <p className="eyebrow">Foundation</p>
              <h2 id="profile-readiness-heading">Profile readiness</h2>
            </div>
            <Link className="fd-row-link" href="/workspace/profile">Edit profile</Link>
          </div>
          <div className="panel-body">
            <div className="pg-progress" aria-label={`Profile ${overview.profileScore}% complete`}>
              <span style={{ width: `${overview.profileScore}%` }} />
            </div>
            <p className="muted small">
              {overview.profileScore}% ready · {formatCount(overview.counts.activeTracks)} active {overview.counts.activeTracks === 1 ? "track" : "tracks"} · {formatCount(overview.counts.confirmedFacts)} confirmed facts
            </p>
            <Link className="btn" href="/workspace/profile">Finish profile</Link>
          </div>
        </section>

        <section className="panel" aria-labelledby="automation-heading">
          <div className="panel-header">
            <div>
              <p className="eyebrow">Automation</p>
              <h2 id="automation-heading">Latest runs</h2>
            </div>
            <Link className="fd-row-link" href="/workspace/jobs">Jobs &amp; history</Link>
          </div>
          <div className="panel-body">
            {overview.runs.length === 0 ? (
              <div className="pg-quiet-state">
                <BriefcaseBusiness size={18} aria-hidden="true" />
                <span>No discovery or preparation runs recorded.</span>
              </div>
            ) : (
              <div className="pg-run-list">
                {overview.runs.map((run) => (
                  <div className="pg-run-row" key={run.id}>
                    <span className={`pg-run-dot pg-run-dot-${run.status}`} aria-hidden="true" />
                    <span>
                      <strong>{run.kind.replaceAll("_", " ")}</strong>
                      <span className="muted small">{formatDateTime(run.createdAt)}</span>
                    </span>
                    <span className="badge">{run.status.replaceAll("_", " ")}</span>
                  </div>
                ))}
              </div>
            )}
            {overview.counts.queuedJobs > 0 ? (
              <p className="muted small">{formatCount(overview.counts.queuedJobs)} job(s) queued for the worker.</p>
            ) : null}
          </div>
        </section>
      </div>

      <section className="panel pg-callout" aria-labelledby="evidence-foundation-heading">
        <div>
          <p className="eyebrow">Evidence first</p>
          <h2 id="evidence-foundation-heading">Make every claim traceable</h2>
          <p>
            Keep source material close to the opportunity. If a claim cannot be supported by
            evidence, the preparation workspace will mark it as a gap instead of inventing it.
          </p>
        </div>
        <div className="fd-page-actions">
          <Link className="btn btn-primary" href="/workspace/evidence">
            <Library size={16} aria-hidden="true" />
            Open evidence
          </Link>
          <Link className="btn" href="/workspace/box">
            <BriefcaseBusiness size={16} aria-hidden="true" />
            Check Box
          </Link>
        </div>
      </section>
    </div>
  );
}