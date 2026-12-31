import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowUpRight, FileText, Globe2, Radar, ShieldCheck } from "lucide-react";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import {
  documentLabel,
  formatDate,
  formatDateTime,
  scoreLabel,
  stageLabel,
  titleCase,
} from "@/lib/workspace-format";
import { getWorkspaceOpportunity } from "@/modules/workspace/postgres";
import { OpportunityControls } from "./opportunity-controls";

export const dynamic = "force-dynamic";

function valueList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((entry) =>
        typeof entry === "string"
          ? entry
          : typeof entry === "object" && entry !== null
            ? Object.values(entry).filter((part) => typeof part === "string").join(" — ")
            : "",
      )
      .filter(Boolean)
      .slice(0, 20);
  }
  if (typeof value === "string") return [value];
  return [];
}

export default async function OpportunityPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await requireStagingPageSession();
  const opportunity = await getWorkspaceOpportunity(
    getPostgresStagingPool(),
    session,
    id,
  );
  if (!opportunity) notFound();
  const requirements = valueList(opportunity.requirements);

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Link href="/workspace/radar">Radar</Link> · Opportunity
          </p>
          <h1>{opportunity.title}</h1>
          <p>
            {opportunity.organization ?? "Independent"} · {opportunity.source} · seen{" "}
            {formatDate(opportunity.firstSeenAt ?? opportunity.createdAt)}
          </p>
        </div>
        <div className="fd-page-actions">
          <a className="btn" href={opportunity.url} target="_blank" rel="noreferrer noopener">
            <ArrowUpRight size={16} aria-hidden="true" />
            Original listing
          </a>
        </div>
      </header>

      <section className="panel pg-opportunity-hero" aria-label="Opportunity summary">
        <div className="pg-opportunity-hero-score">
          <strong>{scoreLabel(opportunity.score)}</strong>
          <span>fit score</span>
        </div>
        <div className="pg-inline-meta">
          <span className="badge">{stageLabel(opportunity.stage)}</span>
          {opportunity.potentialFit ? <span className="badge">Potential fit</span> : null}
          {opportunity.tracks.map((track) => (
            <span className="badge" key={track.id}>{titleCase(track.type)}</span>
          ))}
          <span className="muted small">{opportunity.sourceCount} source(s)</span>
          <span className="muted small">{opportunity.signalCount} signal(s)</span>
        </div>
      </section>

      <div className="overview-grid">
        <div className="pg-side-stack">
          <section className="panel" aria-labelledby="why-this-matters-heading">
            <div className="panel-header">
              <div>
                <p className="eyebrow">Assessment</p>
                <h2 id="why-this-matters-heading">Why this matters</h2>
              </div>
            </div>
            <div className="panel-body">
              {opportunity.explanation ? (
                <p className="pg-prose">{opportunity.explanation}</p>
              ) : null}
              {opportunity.description ? (
                <p className="pg-prose muted">{opportunity.description}</p>
              ) : null}
              {!opportunity.explanation && !opportunity.description ? (
                <p className="muted">No assessment text is recorded for this opportunity yet.</p>
              ) : null}
            </div>
          </section>

          <section className="panel" aria-labelledby="requirements-heading">
            <div className="panel-header">
              <div>
                <p className="eyebrow">Requirements</p>
                <h2 id="requirements-heading">What the work asks for</h2>
              </div>
            </div>
            <div className="panel-body">
              {requirements.length > 0 ? (
                <ul className="pg-list">
                  {requirements.map((item, index) => <li key={index}>{item}</li>)}
                </ul>
              ) : (
                <p className="muted">No structured requirements were captured from the source.</p>
              )}
              {opportunity.submissionRules ? (
                <p className="muted small">Submission rules: {opportunity.submissionRules}</p>
              ) : null}
            </div>
          </section>

          <section className="panel" aria-labelledby="sources-heading">
            <div className="panel-header">
              <div>
                <p className="eyebrow">Evidence trail</p>
                <h2 id="sources-heading">Sources and signals</h2>
              </div>
              <ShieldCheck size={18} className="muted" aria-hidden="true" />
            </div>
            <div className="panel-body">
              {opportunity.sources.length === 0 && opportunity.signals.length === 0 ? (
                <p className="muted">This record has no source observations yet.</p>
              ) : (
                <div className="pg-source-list">
                  {opportunity.sources.map((source) => (
                    <a
                      key={source.id}
                      className="pg-source-row"
                      href={source.url}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      <span className="pg-action-icon"><Globe2 size={16} aria-hidden="true" /></span>
                      <span>
                        <strong>{source.provider}</strong>
                        <span className="muted small">{source.excerpt}</span>
                        <span className="muted small">{formatDateTime(source.observedAt)} · {titleCase(source.verificationStatus)}</span>
                      </span>
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </a>
                  ))}
                  {opportunity.signals.map((signal) => (
                    <a
                      key={signal.id}
                      className="pg-source-row"
                      href={signal.url}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      <span className="pg-action-icon"><Radar size={16} aria-hidden="true" /></span>
                      <span>
                        <strong>{signal.title}</strong>
                        <span className="muted small">{signal.excerpt}</span>
                        <span className="muted small">{titleCase(signal.kind)} · {formatDateTime(signal.observedAt)}</span>
                      </span>
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>

        <div className="pg-side-stack">
          <OpportunityControls
            opportunityId={opportunity.id}
            stage={opportunity.stage}
            nextAction={opportunity.nextAction ?? ""}
          />

          <section className="panel" aria-labelledby="documents-heading">
            <div className="panel-header">
              <div>
                <p className="eyebrow">Preparation</p>
                <h2 id="documents-heading">Documents</h2>
              </div>
              <FileText size={17} className="muted" aria-hidden="true" />
            </div>
            <div className="panel-body pg-document-list">
              {opportunity.documents.length === 0 ? (
                <p className="muted">No documents have been prepared for this opportunity.</p>
              ) : (
                opportunity.documents.map((document) => (
                  <Link className="pg-document-row" key={document.id} href="/workspace/approvals">
                    <span>
                      <strong>{documentLabel(document.type)}</strong>
                      <span className="muted small">Revision {document.revision}</span>
                    </span>
                    <span className="badge">{document.status.replaceAll("_", " ")}</span>
                  </Link>
                ))
              )}
              <Link className="btn" href="/workspace/preparation">Open preparation</Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
