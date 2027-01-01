import Link from "next/link";
import { FileCheck2, FileText, FolderKanban, ShieldCheck } from "lucide-react";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import { formatDate, formatDateTime, titleCase } from "@/lib/workspace-format";
import { listWorkspaceEvidence } from "@/modules/workspace/postgres";
import { listStagingProfileFacts } from "@/modules/profile/postgres";
import { EvidenceFactsReview, type ReviewFact } from "./evidence-facts-review";
import { EvidenceExtractButton } from "./evidence-extract-button";
import { ManualFactForm } from "./manual-fact-form";

export const dynamic = "force-dynamic";

function fileSize(value: string): string {
  const bytes = Number(value);
  if (!Number.isFinite(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default async function WorkspaceEvidencePage() {
  const session = await requireStagingPageSession();
  const pool = getPostgresStagingPool();
  const [evidence, profileFacts] = await Promise.all([
    listWorkspaceEvidence(pool, session),
    listStagingProfileFacts(pool, session),
  ]);
  const confirmed = evidence.facts.filter((fact) => fact.status === "confirmed").length;
  const proposed = evidence.facts.filter((fact) => fact.status === "proposed").length;
  const sourceNames = new Map(evidence.facts.map((fact) => [fact.id, fact.sourceName]));
  const reviewFacts: ReviewFact[] = profileFacts
    .map((fact) => ({
      id: fact.id,
      type: fact.type,
      key: fact.key,
      value: fact.value,
      confidence: fact.confidence,
      status: fact.status,
      sourceName: sourceNames.get(fact.id) ?? null,
      sourceType: fact.sourceType,
    }))
    .sort((a, b) => {
      const rank = (status: string) => (status === "proposed" ? 0 : status === "confirmed" ? 1 : 2);
      return rank(a.status) - rank(b.status);
    });

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Evidence library</p>
          <h1>Proof you can point to</h1>
          <p>
            Source files, extracted facts and review flags for this workspace. Confirm facts
            only when the source genuinely supports them.
          </p>
        </div>
        <div className="fd-page-actions">
          <Link className="btn btn-primary" href="/workspace/box">
            <FolderKanban size={16} aria-hidden="true" />
            Connect source folder
          </Link>
          <Link className="btn" href="/workspace/profile">
            <FileCheck2 size={16} aria-hidden="true" />
            Review profile facts
          </Link>
        </div>
      </header>

      <section className="pg-metrics" aria-label="Evidence summary">
        <div className="panel metric-card"><span className="pg-metric-kicker">Files</span><strong>{evidence.files.length}</strong><span className="muted small">Recent indexed files</span></div>
        <div className="panel metric-card"><span className="pg-metric-kicker">Confirmed facts</span><strong>{confirmed}</strong><span className="muted small">Ready to use in preparation</span></div>
        <div className="panel metric-card"><span className="pg-metric-kicker">Awaiting decision</span><strong>{proposed}</strong><span className="muted small">Proposed profile facts</span></div>
        <div className="panel metric-card"><span className="pg-metric-kicker">Open flags</span><strong>{evidence.flags.length}</strong><span className="muted small">Need a source check</span></div>
      </section>

      {evidence.flags.length > 0 ? (
        <section className="panel" aria-labelledby="review-flags-heading">
          <div className="panel-header">
            <div>
              <p className="eyebrow">Review queue</p>
              <h2 id="review-flags-heading">Open evidence flags</h2>
            </div>
            <ShieldCheck size={18} className="muted" aria-hidden="true" />
          </div>
          <div className="panel-body pg-action-list">
            {evidence.flags.map((flag) => (
              <div className="pg-action-row pg-static-action" key={flag.id}>
                <span className="pg-action-icon"><ShieldCheck size={16} aria-hidden="true" /></span>
                <span>
                  <strong>{flag.reason}</strong>
                  <span className="muted small">{titleCase(flag.entityType)} · opened {formatDateTime(flag.createdAt)}</span>
                </span>
                <span className="badge">{flag.status}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="panel" aria-labelledby="evidence-files-heading">
        <div className="panel-header">
          <div>
            <p className="eyebrow">Source library</p>
            <h2 id="evidence-files-heading">Evidence files</h2>
          </div>
          <span className="badge">
            {evidence.files.length} {evidence.files.length === 1 ? "file" : "files"}
          </span>
        </div>
        <div className="panel-body">
          {evidence.files.length === 0 ? (
            <div className="empty-state pg-empty">
              <FileText size={22} aria-hidden="true" />
              <strong>No evidence files yet</strong>
              <p>Import documents from your Box folder to build a traceable source library.</p>
              <Link className="btn" href="/workspace/box">Open Box connection</Link>
            </div>
          ) : (
            <div className="fd-table-wrap">
              <table className="fd-table">
                <thead>
                  <tr>
                    <th>File</th>
                    <th>Type</th>
                    <th>Extracted</th>
                    <th>Indexed</th>
                    <th>Status</th>
                    {session.role === "owner" ? <th>AI review</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {evidence.files.map((file) => (
                    <tr key={file.id}>
                      <td><strong>{file.name}</strong><div className="muted small">{fileSize(file.size)}</div></td>
                      <td>{file.mime}</td>
                      <td>
                        {file.itemCount} {file.itemCount === 1 ? "item" : "items"}
                      </td>
                      <td>{formatDate(file.indexedAt)}</td>
                      <td><span className="badge">{file.status}</span></td>
                      {session.role === "owner" ? (
                        <td>
                          <EvidenceExtractButton fileId={file.id} fileName={file.name} />
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="panel" aria-labelledby="manual-fact-heading">
        <div className="panel-header">
          <div>
            <p className="eyebrow">Add it yourself</p>
            <h2 id="manual-fact-heading">Add a profile fact</h2>
          </div>
        </div>
        <div className="panel-body">
          <ManualFactForm />
        </div>
      </section>

      <section className="panel" aria-labelledby="evidence-facts-heading">
        <div className="panel-header">
          <div>
            <p className="eyebrow">Profile evidence</p>
            <h2 id="evidence-facts-heading">Extracted facts</h2>
          </div>
          <Link className="fd-row-link" href="/workspace/profile">Open full profile</Link>
        </div>
        <div className="panel-body">
          <EvidenceFactsReview initialFacts={reviewFacts} />
        </div>
      </section>
    </div>
  );
}
