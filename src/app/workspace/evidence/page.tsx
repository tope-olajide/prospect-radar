import Link from "next/link";
import { FileCheck2, FileText, FolderKanban, ShieldCheck } from "lucide-react";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import { formatDate, formatDateTime, titleCase } from "@/lib/workspace-format";
import { listWorkspaceEvidence } from "@/modules/workspace/postgres";

export const dynamic = "force-dynamic";

function fileSize(value: string): string {
  const bytes = Number(value);
  if (!Number.isFinite(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const FACT_STATUS_LABELS: Record<string, string> = {
  proposed: "Needs decision",
  confirmed: "Confirmed",
  rejected: "Rejected",
};

export default async function WorkspaceEvidencePage() {
  const session = await requireStagingPageSession();
  const evidence = await listWorkspaceEvidence(getPostgresStagingPool(), session);
  const confirmed = evidence.facts.filter((fact) => fact.status === "confirmed").length;
  const proposed = evidence.facts.filter((fact) => fact.status === "proposed").length;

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
          <span className="badge">{evidence.files.length} files</span>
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
                  <tr><th>File</th><th>Type</th><th>Extracted</th><th>Indexed</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {evidence.files.map((file) => (
                    <tr key={file.id}>
                      <td><strong>{file.name}</strong><div className="muted small">{fileSize(file.size)}</div></td>
                      <td>{file.mime}</td>
                      <td>{file.itemCount} items</td>
                      <td>{formatDate(file.indexedAt)}</td>
                      <td><span className="badge">{file.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="panel" aria-labelledby="evidence-facts-heading">
        <div className="panel-header">
          <div>
            <p className="eyebrow">Profile evidence</p>
            <h2 id="evidence-facts-heading">Extracted facts</h2>
          </div>
          <Link className="fd-row-link" href="/workspace/profile">Manage facts</Link>
        </div>
        <div className="panel-body">
          {evidence.facts.length === 0 ? (
            <p className="muted">No facts have been extracted from evidence yet.</p>
          ) : (
            <div className="fd-table-wrap">
              <table className="fd-table">
                <thead>
                  <tr><th>Fact</th><th>Type</th><th>Source</th><th>Confidence</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {evidence.facts.map((fact) => (
                    <tr key={fact.id}>
                      <td><strong>{fact.key}</strong><div className="muted small">{fact.value}</div></td>
                      <td>{titleCase(fact.type)}</td>
                      <td>{fact.sourceName ?? "No linked file"}</td>
                      <td>{titleCase(fact.confidence)}</td>
                      <td><span className="badge">{FACT_STATUS_LABELS[fact.status] ?? fact.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
