import Link from "next/link";
import {
  ArrowUpRight,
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
  scoreLabel,
  stageLabel,
} from "@/lib/workspace-format";
import { matchLabel } from "@/modules/discovery/scoring";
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

  const setupSteps = [
    {
      done: overview.profileScore >= 100,
      title: "Finish your profile",
      body: "Add the experience and details you want opportunities to be matched against.",
      href: "/workspace/profile",
      action: "Open profile",
    },
    {
      done: overview.counts.confirmedFacts > 0,
      title: "Confirm your evidence",
      body: "Only facts you have confirmed are used when preparing documents.",
      href: "/workspace/evidence",
      action: "Review evidence",
    },
    {
      done: overview.counts.activeTracks > 0,
      title: "Choose what you are looking for",
      body: "Turn on Career, Client acquisition or Project discovery preferences.",
      href: "/workspace/growth",
      action: "Set preferences",
    },
    {
      done: overview.counts.opportunities > 0,
      title: "Find your first opportunities",
      body: "Run a search from Discovery activity and review what reaches Radar.",
      href: "/workspace/jobs",
      action: "Open discovery",
    },
    {
      done: overview.counts.savedToPipeline > 0,
      title: "Save an opportunity to your pipeline",
      body: "Track what you are pursuing so you always know the next action.",
      href: "/workspace/radar",
      action: "Open Radar",
    },
  ];
  const nextSteps = setupSteps.filter((step) => !step.done).slice(0, 3);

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
            Prepare a document
          </Link>
        </div>
      </header>

      <section aria-label="Workspace summary" className="pg-metrics">
        <Link className="panel metric-card" href="/workspace/radar">
          <span className="pg-metric-kicker">Strong matches</span>
          <strong>{formatCount(overview.counts.strongMatches)}</strong>
          <span className="muted small">
            Keyword score 70+ out of {formatCount(overview.counts.opportunities)} on Radar
          </span>
        </Link>
        <Link className="panel metric-card" href="/workspace/pipeline">
          <span className="pg-metric-kicker">Saved to pipeline</span>
          <strong>{formatCount(overview.counts.savedToPipeline)}</strong>
          <span className="muted small">Opportunities you are pursuing</span>
        </Link>
        <Link className="panel metric-card" href="/workspace/evidence">
          <span className="pg-metric-kicker">Evidence files</span>
          <strong>{formatCount(overview.counts.evidenceFiles)}</strong>
          <span className="muted small">
            {formatCount(overview.counts.confirmedFacts)} confirmed profile{" "}
            {overview.counts.confirmedFacts === 1 ? "fact" : "facts"}
          </span>
        </Link>
        <Link className="panel metric-card" href="/workspace/approvals">
          <span className="pg-metric-kicker">Waiting for approval</span>
          <strong>{formatCount(overview.counts.pendingDocuments)}</strong>
          <span className="muted small">Latest document revisions not yet approved</span>
        </Link>
      </section>

      {nextSteps.length > 0 ? (
        <section className="panel" aria-labelledby="next-steps-heading">
          <div className="panel-header">
            <div>
              <p className="eyebrow">Start here</p>
              <h2 id="next-steps-heading">Next steps on your desk</h2>
            </div>
          </div>
          <div className="panel-body">
            <div className="pg-action-list">
              {nextSteps.map((step) => (
                <Link className="pg-action-row" key={step.title} href={step.href}>
                  <span>
                    <strong>{step.title}</strong>
                    <span className="muted small">{step.body}</span>
                  </span>
                  <span className="small">{step.action}</span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <div className="overview-grid">
        <section className="panel" aria-labelledby="priority-opportunities-heading">
          <div className="panel-header">
            <div>
              <p className="eyebrow">Focus</p>
              <h2 id="priority-opportunities-heading">Top opportunities</h2>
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
                      <strong>{matchLabel(opportunity.score)}</strong>
                      <span>
                        {opportunity.score === null
                          ? "no score"
                          : `${scoreLabel(opportunity.score)} / 100`}
                      </span>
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
                <p className="eyebrow">Highest keyword score</p>
                <h2 id="featured-opportunity-heading">Top opportunity</h2>
              </div>
            </div>
            <div className="panel-body">
              {featured ? (
                <div className="pg-featured-opportunity">
                  <div className="badge">{matchLabel(featured.score)}</div>
                  <h3>{featured.title}</h3>
                  <p>{featured.organization ?? "Independent"} · {featured.source}</p>
                  <div className="pg-feature-meta">
                    <span>
                      <strong>{scoreLabel(featured.score)}</strong> / 100 keyword screen
                    </span>
                    <span><strong>{formatCount(featured.sourceCount)}</strong> sources</span>
                  </div>
                  {featured.explanation ? (
                    <p className="muted small">{featured.explanation}</p>
                  ) : (
                    <p className="muted small">This opportunity has not been scored yet.</p>
                  )}
                  <Link
                    className="btn btn-primary"
                    href={`/workspace/opportunities/${featured.id}`}
                  >
                    Open opportunity
                  </Link>
                </div>
              ) : (
                <p className="muted">Opportunities will appear here once discovery has some results.</p>
              )}
            </div>
          </section>
        </div>
      </div>

      <section className="panel pg-callout" aria-labelledby="evidence-foundation-heading">
        <div>
          <p className="eyebrow">Evidence first</p>
          <h2 id="evidence-foundation-heading">Make every claim traceable</h2>
          <p>
            Keep source material close to the opportunity. Only confirmed facts are used
            when preparing a document, so gaps stay visible instead of being invented.
          </p>
        </div>
        <div className="fd-page-actions">
          <Link className="btn btn-primary" href="/workspace/evidence">
            <Library size={16} aria-hidden="true" />
            Open evidence
          </Link>
          <Link className="btn" href="/workspace/box">
            Connect Box
          </Link>
        </div>
      </section>
    </div>
  );
}
