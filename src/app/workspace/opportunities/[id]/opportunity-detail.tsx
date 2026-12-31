"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  BookmarkCheck,
  Building2,
  MapPin,
  Play,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { EmptyState, StatusBadge } from "@/components/ui";
import { mutateJson, readJson } from "@/lib/client-api";
import {
  coveragePercent,
  formatDate,
  formatDateTime,
  inferTrack,
  priorityTone,
  scoreValue,
  sourceHost,
  stageLabel,
  trackLabel,
  trackTone,
  viewFor,
  type Opportunity,
} from "@/lib/opportunity-view";

type Signal = {
  id: string;
  kind: "direct_request" | "inferred_need";
  title: string;
  excerpt: string;
  sourceUrl: string;
  observedAt: string;
  contact: { name?: string | null; role?: string | null; sourceUrl?: string } | null;
  serviceFit: string[];
  discoveryQuestion: string | null;
};

export function OpportunityDetail({ id }: { id: string }) {
  const router = useRouter();
  const [opportunity, setOpportunity] = useState<Opportunity | null>(null);
  const [signals, setSignals] = useState<Signal[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pipelineBusy, setPipelineBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let ignored = false;
    async function load() {
      try {
        const [data, signalData] = await Promise.all([
          readJson<{ opportunity: Opportunity }>(`/api/opportunities/${id}`),
          readJson<{ items: Signal[] }>(`/api/signals?opportunityId=${encodeURIComponent(id)}`),
        ]);
        if (ignored) return;
        setOpportunity(data.opportunity);
        setSignals(signalData.items);
      } catch (caught) {
        if (!ignored) setError(caught instanceof Error ? caught.message : "The opportunity could not be opened.");
      } finally {
        if (!ignored) setLoading(false);
      }
    }
    void load();
    return () => {
      ignored = true;
    };
  }, [id]);

  async function changeStage(nextStage: "saved" | "dismissed") {
    if (!opportunity || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await mutateJson<{ opportunity: Opportunity }>(
        `/api/opportunities/${opportunity.id}`,
        "PATCH",
        { stage: nextStage, version: opportunity.version },
      );
      setOpportunity(data.opportunity);
      setNotice(`Opportunity marked ${stageLabel(nextStage).toLowerCase()}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The opportunity could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function openPipeline() {
    if (!opportunity || pipelineBusy) return;
    setPipelineBusy(true);
    setError("");
    try {
      await readJson(`/api/opportunities/${opportunity.id}/pipeline`);
      const recordTrack = inferTrack(opportunity) ?? "career";
      router.push(
        `/workspace/pipeline?opportunity=${encodeURIComponent(opportunity.id)}&track=${recordTrack}`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The pipeline record could not be prepared.");
      setPipelineBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="page-stack">
        <div className="fd-record-back">
          <Link href="/workspace/radar">
            <ArrowLeft size={14} aria-hidden="true" />
            Opportunity Radar
          </Link>
        </div>
        <div className="fd-card fd-table-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </div>
    );
  }

  if (!opportunity) {
    return (
      <div className="page-stack">
        <div className="fd-record-back">
          <Link href="/workspace/radar">
            <ArrowLeft size={14} aria-hidden="true" />
            Opportunity Radar
          </Link>
        </div>
        <EmptyState
          title="This opportunity is not available"
          description={error || "It may have been removed from this workspace."}
          action={
            <Link href="/workspace/radar" className="btn btn-secondary">
              Back to Radar
            </Link>
          }
        />
      </div>
    );
  }

  const track = inferTrack(opportunity);
  const view = viewFor(opportunity, track);
  const score = scoreValue(view.score);
  const coverage = coveragePercent(view.coverage);
  const assessment = track
    ? opportunity.assessments.find((entry) => entry.trackType === track)
    : opportunity.assessments[0];
  const dimensions = assessment?.assessment.dimensions ?? [];
  const unknowns = assessment?.assessment.unknowns ?? [];

  return (
    <div className="page-stack fd-record">
      <div className="fd-record-back">
        <Link href="/workspace/radar">
          <ArrowLeft size={14} aria-hidden="true" />
          Opportunity Radar
        </Link>
      </div>

      <header className="page-header fd-record-header">
        <div>
          <div className="fd-record-eyebrow">
            <span className="eyebrow">{trackLabel(track)}</span>
            <StatusBadge tone={priorityTone(view.priority)}>{view.priority ?? "Unscored"}</StatusBadge>
            <StatusBadge tone={opportunity.stage === "saved" ? "cyan" : opportunity.stage === "dismissed" ? "rose" : "neutral"}>
              {stageLabel(opportunity.stage)}
            </StatusBadge>
          </div>
          <h1>{opportunity.title}</h1>
          <p className="fd-record-org">
            {opportunity.organization ? (
              <>
                <Building2 size={14} aria-hidden="true" />
                {opportunity.organization}
              </>
            ) : null}
            {opportunity.location ? (
              <>
                <MapPin size={14} aria-hidden="true" />
                {opportunity.location}
              </>
            ) : null}
            {opportunity.workMode ? <span>{opportunity.workMode}</span> : null}
          </p>
        </div>
        <div className="fd-page-actions fd-record-actions">
          <a href={opportunity.url} target="_blank" rel="noreferrer noopener" className="btn btn-secondary">
            Original source
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy || opportunity.stage === "saved"}
            onClick={() => void changeStage("saved")}
          >
            <BookmarkCheck size={15} aria-hidden="true" />
            {opportunity.stage === "saved" ? "Saved" : "Save"}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy || opportunity.stage === "dismissed"}
            onClick={() => void changeStage("dismissed")}
          >
            <XCircle size={15} aria-hidden="true" />
            {opportunity.stage === "dismissed" ? "Dismissed" : "Dismiss"}
          </button>
        </div>
      </header>

      {error ? (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div className="alert alert-success" role="status">
          {notice}
        </div>
      ) : null}

      <div className="fd-record-actions-row">
        <Link href={`/workspace/preparation?opportunity=${encodeURIComponent(opportunity.id)}`} className="btn btn-primary">
          <Send size={15} aria-hidden="true" />
          Prepare response
        </Link>
        <button type="button" className="btn btn-secondary" onClick={() => void openPipeline()} disabled={pipelineBusy}>
          {pipelineBusy ? <Play size={15} className="fd-spin" aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
          Open in pipeline
        </button>
        <span className="fd-muted-note">
          {opportunity.verifiedAt ? `Last verified ${formatDateTime(opportunity.verifiedAt)}` : "Not yet independently verified"}
        </span>
      </div>

      <div className="fd-record-grid">
        <div className="fd-record-main">
          <section className="fd-card fd-record-section">
            <div className="fd-record-section-head">
              <div>
                <p className="eyebrow">Assessment</p>
                <h2>Why this ranks here</h2>
              </div>
              <StatusBadge tone={trackTone(track)}>{trackLabel(track)}</StatusBadge>
            </div>
            {assessment ? (
              <>
                {view.explanation ? <p className="fd-record-lead">{view.explanation}</p> : null}
                {view.nextAction ? (
                  <div className="fd-next-action">
                    <span>Next action</span>
                    <strong>{view.nextAction}</strong>
                  </div>
                ) : null}
                {dimensions.length ? (
                  <div className="fd-dimensions">
                    {dimensions.map((dimension) => (
                      <div className="fd-dimension" key={dimension.name}>
                        <div className="fd-dimension-head">
                          <strong>{dimension.name}</strong>
                          <span>{scoreValue(dimension.score)} / 100</span>
                        </div>
                        <div className="fd-dimension-bar" aria-hidden="true">
                          <span
                            style={{
                              width: `${Math.max(0, Math.min(100, dimension.score === null ? 0 : Number(scoreValue(dimension.score))))}%`,
                            }}
                          />
                        </div>
                        <p>{dimension.explanation}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p>No score dimensions were returned for this assessment.</p>
                )}
                {unknowns.length ? (
                  <div className="fd-unknowns">
                    <strong>Unknowns to confirm</strong>
                    <ul>
                      {unknowns.map((unknown) => (
                        <li key={unknown}>{unknown}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
            ) : (
              <p>This opportunity has no persisted assessment yet. Run the relevant track scan to score it.</p>
            )}
          </section>

          <section className="fd-card fd-record-section">
            <div className="fd-record-section-head">
              <div>
                <p className="eyebrow">Brief</p>
                <h2>What the source says</h2>
              </div>
            </div>
            <p className="fd-record-description">{opportunity.description || "No description was captured from the source."}</p>
            {opportunity.deliverables.length ? (
              <div className="fd-detail-list">
                <h3>Deliverables</h3>
                <ul>
                  {opportunity.deliverables.map((deliverable) => (
                    <li key={deliverable}>{deliverable}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {opportunity.submissionRules ? (
              <div className="fd-detail-list">
                <h3>Submission rules</h3>
                <p>{opportunity.submissionRules}</p>
              </div>
            ) : null}
          </section>

          <section className="fd-card fd-record-section">
            <div className="fd-record-section-head">
              <div>
                <p className="eyebrow">Evidence</p>
                <h2>Source observations</h2>
              </div>
              <span className="fd-muted-note">{opportunity.observations.length} captured</span>
            </div>
            {opportunity.observations.length ? (
              <div className="fd-observations">
                {opportunity.observations.map((observation) => (
                  <article className="fd-observation" key={observation.id}>
                    <div className="fd-observation-meta">
                      <span>{observation.provider}</span>
                      <span>{observation.verificationStatus}</span>
                      <span>{formatDateTime(observation.observedAt)}</span>
                    </div>
                    <p>{observation.excerpt}</p>
                    <div className="fd-observation-links">
                      <a href={observation.sourceUrl} target="_blank" rel="noreferrer noopener">
                        Open original source
                        <ArrowUpRight size={12} aria-hidden="true" />
                      </a>
                      {observation.applicationUrl ? (
                        <a href={observation.applicationUrl} target="_blank" rel="noreferrer noopener">
                          Application page
                          <ArrowUpRight size={12} aria-hidden="true" />
                        </a>
                      ) : null}
                      <span>{sourceHost(observation.sourceUrl)}</span>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState title="No observations stored" description="This record exists without a captured source excerpt." />
            )}
          </section>

          <section className="fd-card fd-record-section">
            <div className="fd-record-section-head">
              <div>
                <p className="eyebrow">Signals</p>
                <h2>Requests and inferred needs</h2>
              </div>
              <span className="fd-muted-note">{signals.length} linked</span>
            </div>
            {signals.length ? (
              <div className="fd-signals">
                {signals.map((signal) => (
                  <article className="fd-signal" key={signal.id}>
                    <div className="fd-signal-head">
                      <strong>{signal.title}</strong>
                      <span>{signal.kind === "direct_request" ? "Direct request" : "Inferred need"}</span>
                    </div>
                    <p>{signal.excerpt}</p>
                    {signal.contact?.name || signal.contact?.role ? (
                      <span className="fd-signal-contact">
                        {[signal.contact.name, signal.contact.role].filter(Boolean).join(" · ")}
                      </span>
                    ) : null}
                    {signal.discoveryQuestion ? (
                      <div className="fd-discovery-question">
                        <span>Discovery question</span>
                        <strong>{signal.discoveryQuestion}</strong>
                      </div>
                    ) : null}
                    {signal.sourceUrl ? (
                      <a href={signal.sourceUrl} target="_blank" rel="noreferrer noopener">
                        Open signal source
                        <ArrowUpRight size={12} aria-hidden="true" />
                      </a>
                    ) : null}
                  </article>
                ))}
              </div>
            ) : (
              <p>No service signals are linked to this opportunity.</p>
            )}
          </section>
        </div>

        <aside className="fd-record-side">
          <section className="fd-card fd-fit-card">
            <p className="eyebrow">Fit snapshot</p>
            <div className="fd-fit-score">
              <strong>{score}</strong>
              <span>/ 100</span>
            </div>
            <div className="fd-fit-bar" aria-hidden="true">
              <span style={{ width: `${score === "—" ? 0 : Number(score)}%` }} />
            </div>
            <p>{coverage === null ? "Evidence coverage is not available for this score." : `${coverage}% of the scoring inputs are backed by evidence.`}</p>
            <div className="fd-fit-note">
              <ShieldCheck size={15} aria-hidden="true" />
              <span>Scores reflect your profile preferences. Check the evidence before relying on them.</span>
            </div>
          </section>

          <section className="fd-card fd-record-section">
            <div className="fd-record-section-head">
              <div>
                <p className="eyebrow">Logistics</p>
                <h2>Record details</h2>
              </div>
            </div>
            <dl className="fd-record-facts">
              <div>
                <dt>Provider</dt>
                <dd>{opportunity.provider}</dd>
              </div>
              <div>
                <dt>Availability</dt>
                <dd>{opportunity.availability === "open" ? "Open" : opportunity.availability}</dd>
              </div>
              <div>
                <dt>Published</dt>
                <dd>{formatDate(opportunity.publishedAt)}</dd>
              </div>
              <div>
                <dt>Deadline</dt>
                <dd>{formatDate(opportunity.deadlineAt)}</dd>
              </div>
              <div>
                <dt>First seen</dt>
                <dd>{formatDate(opportunity.firstSeenAt)}</dd>
              </div>
              <div>
                <dt>Record version</dt>
                <dd>{opportunity.version}</dd>
              </div>
            </dl>
            <a className="btn btn-secondary fd-full-button" href={opportunity.url} target="_blank" rel="noreferrer noopener">
              View original record
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </section>
        </aside>
      </div>
    </div>
  );
}
