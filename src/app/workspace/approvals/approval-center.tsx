"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Check, FileCheck2, ListChecks, X } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { ApiRequestError, mutateJson } from "@/lib/client-api";

export type ApprovalRun = {
  id: string;
  status: string;
  statusDetail: string | null;
  instruction: string | null;
  trackIds: string[];
  plan: {
    purpose: string;
    requiresApproval?: boolean;
    steps: Array<{ tool: string; args: Record<string, unknown> }>;
  };
  budget: { maxSteps: number; maxMs: number; maxCredits: number };
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
  result: Record<string, unknown>;
};

export type ApprovalDocument = {
  id: string;
  action: string;
  destination: string;
  revision: number;
  approvedAt: string;
  approvedBy: string;
  source: string;
  documentType: string;
  opportunityId: string | null;
  opportunityTitle: string | null;
  organization: string | null;
  contentExcerpt: string;
};

type ApprovalTab = "awaiting" | "approved" | "rejected";
type Decision = "approve" | "reject";

const TAB_LABELS: Record<ApprovalTab, string> = {
  awaiting: "Awaiting decision",
  approved: "Approved",
  rejected: "Rejected / withdrawn",
};

const DOCUMENT_LABELS: Record<string, string> = {
  resume: "Resume",
  cover_letter: "Cover letter",
  application_answers: "Application answers",
  company_brief: "Company brief",
  outreach: "Outreach",
  discovery_questions: "Discovery questions",
  follow_up: "Follow-up",
  proposal: "Proposal",
};

function formatDate(value: string | null): string {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function readableStatus(status: string): string {
  return status.replaceAll("_", " ");
}

function trackName(value: string): string {
  return value === "career" ? "Career" : value === "client" ? "Client acquisition" : value === "project" ? "Projects" : value;
}

function runTitle(run: ApprovalRun): string {
  return run.plan.purpose || run.instruction || "Workspace review";
}

export function ApprovalCenter({
  runs: initialRuns,
  documents,
  initialRunId,
}: {
  runs: ApprovalRun[];
  documents: ApprovalDocument[];
  initialRunId: string;
}) {
  const [runs, setRuns] = useState(initialRuns);
  const [tab, setTab] = useState<ApprovalTab>(
    initialRuns.some((run) => run.id === initialRunId && run.status === "pending_review")
      ? "awaiting"
      : "awaiting",
  );
  const [selectedKey, setSelectedKey] = useState(
    initialRuns.some((run) => run.id === initialRunId) ? `run:${initialRunId}` : "",
  );
  const [decision, setDecision] = useState<Decision | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const grouped = useMemo(
    () => ({
      awaiting: runs.filter((run) => run.status === "pending_review"),
      approved: runs.filter((run) => run.status !== "pending_review" && run.status !== "cancelled"),
      rejected: runs.filter((run) => run.status === "cancelled"),
    }),
    [runs],
  );

  const items = useMemo(() => {
    if (tab === "awaiting") {
      return grouped.awaiting.map((run) => ({ key: `run:${run.id}`, run, document: null as ApprovalDocument | null }));
    }
    if (tab === "rejected") {
      return grouped.rejected.map((run) => ({ key: `run:${run.id}`, run, document: null as ApprovalDocument | null }));
    }
    return [
      ...documents.map((document) => ({
        key: `document:${document.id}`,
        run: null as ApprovalRun | null,
        document,
        at: document.approvedAt,
      })),
      ...grouped.approved.map((run) => ({
        key: `run:${run.id}`,
        run,
        document: null as ApprovalDocument | null,
        at: run.updatedAt,
      })),
    ]
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
      .map(({ at: _at, ...item }) => item);
  }, [documents, grouped, tab]);

  const selectedItem = items.find((item) => item.key === selectedKey) ?? items[0] ?? null;
  const selectedRun = selectedItem?.run ?? null;
  const selectedDocument = selectedItem?.document ?? null;

  const counts: Record<ApprovalTab, number> = {
    awaiting: grouped.awaiting.length,
    approved: grouped.approved.length + documents.length,
    rejected: grouped.rejected.length,
  };

  const applyDecision = async () => {
    if (!selectedRun || !decision) return;
    setBusy(true);
    setError("");
    try {
      const data = await mutateJson<{ run: ApprovalRun }>(`/api/runs/${selectedRun.id}/control`, "POST", {
        action: decision,
      });
      setRuns((current) => current.map((run) => (run.id === data.run.id ? data.run : run)));
      setTab(decision === "approve" ? "approved" : "rejected");
      setSelectedKey(`run:${selectedRun.id}`);
      setDecision(null);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : "The decision could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-stack fd-approvals">
      <header className="fd-card fd-module-hero">
        <div>
          <p className="eyebrow">Approvals</p>
          <h1>Decisions, not just notifications.</h1>
          <p>
            Review the exact plan before it is queued. Approval does not mean an external action succeeded; delivery and
            execution state stay visible and separate.
          </p>
        </div>
      </header>

      {error ? <div className="alert alert-error" role="alert">{error}</div> : null}

      <div className="fd-approval-tabs" role="tablist" aria-label="Approval state">
        {(Object.keys(TAB_LABELS) as ApprovalTab[]).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? "is-active" : ""}
            onClick={() => {
              setTab(key);
              setSelectedKey("");
            }}
          >
            {TAB_LABELS[key]}
            <span>{counts[key]}</span>
          </button>
        ))}
      </div>

      <div className="fd-approval-grid">
        <section className="fd-card fd-approval-list" aria-label={TAB_LABELS[tab]}>
          {items.length === 0 ? (
            <div className="fd-inline-empty">
              <strong>Nothing in this view.</strong>
              <p>Approval state changes will appear here after the server confirms them.</p>
            </div>
          ) : (
            <ul>
              {items.map((item) => {
                const run = item.run;
                const document = item.document;
                const isSelected = selectedItem?.key === item.key;
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      className={isSelected ? "is-selected" : ""}
                      aria-pressed={isSelected}
                      onClick={() => setSelectedKey(item.key)}
                    >
                      <span className="fd-approval-row-icon" aria-hidden="true">
                        {run ? <ListChecks size={17} /> : <FileCheck2 size={17} />}
                      </span>
                      <span className="fd-approval-row-copy">
                        <span className="fd-approval-kind">{run ? "Agent plan" : "Approved document"}</span>
                        <strong>
                          {run
                            ? runTitle(run)
                            : `${DOCUMENT_LABELS[document?.documentType ?? ""] ?? document?.documentType} · ${
                                document?.opportunityTitle ?? "Standalone document"
                              }`}
                        </strong>
                        <span>
                          {run
                            ? `${run.trackIds.map(trackName).join(", ") || "No track selected"} · ${formatDate(run.createdAt)}`
                            : `${document?.action} → ${document?.destination} · ${formatDate(document?.approvedAt ?? null)}`}
                        </span>
                      </span>
                      <span className={`fd-approval-status status-${run?.status ?? "approved"}`}>
                        {run ? readableStatus(run.status) : "approved"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <aside className="fd-card fd-approval-detail" aria-live="polite">
          {selectedRun ? (
            <>
              <div className="fd-approval-detail-head">
                <div>
                  <p className="eyebrow">Agent plan</p>
                  <h2>{runTitle(selectedRun)}</h2>
                </div>
                <span className={`fd-approval-status status-${selectedRun.status}`}>
                  {readableStatus(selectedRun.status)}
                </span>
              </div>
              <dl className="fd-approval-meta">
                <div>
                  <dt>Requested</dt>
                  <dd>{formatDate(selectedRun.createdAt)}</dd>
                </div>
                <div>
                  <dt>Tracks</dt>
                  <dd>{selectedRun.trackIds.map(trackName).join(", ") || "No track selected"}</dd>
                </div>
                <div>
                  <dt>Budget</dt>
                  <dd>
                    {selectedRun.budget.maxSteps} steps · {Math.round(selectedRun.budget.maxMs / 1000)}s ·{" "}
                    {selectedRun.budget.maxCredits} credits
                  </dd>
                </div>
                <div>
                  <dt>What happens</dt>
                  <dd>{selectedRun.plan.purpose || "The plan defines the work to be queued."}</dd>
                </div>
                <div className="is-wide">
                  <dt>Instruction</dt>
                  <dd>{selectedRun.instruction || "No extra instruction was recorded."}</dd>
                </div>
              </dl>

              {selectedRun.plan.steps.length > 0 ? (
                <ol className="fd-plan-steps">
                  {selectedRun.plan.steps.map((step, index) => (
                    <li key={`${step.tool}-${index}`}>
                      <span>{String(index + 1).padStart(2, "0")}</span>
                      <div>
                        <strong>{step.tool.replaceAll("_", " ")}</strong>
                        <code>{JSON.stringify(step.args)}</code>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="fd-approval-note">No plan steps were recorded.</p>
              )}

              <p className="fd-approval-note">
                {selectedRun.status === "pending_review"
                  ? "Approving queues this plan for the worker. It is not evidence that a step ran or an external action succeeded."
                  : selectedRun.statusDetail || "The server has not recorded a status detail for this run."}
              </p>

              {selectedRun.status === "pending_review" ? (
                <div className="fd-approval-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() => setDecision("approve")}
                  >
                    <Check size={16} aria-hidden="true" />
                    Approve this action
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={busy}
                    onClick={() => setDecision("reject")}
                  >
                    <X size={16} aria-hidden="true" />
                    Reject
                  </button>
                </div>
              ) : null}

              <Link href={`/workspace/agent?run=${encodeURIComponent(selectedRun.id)}`} className="fd-text-link">
                Open the agent run <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </>
          ) : selectedDocument ? (
            <>
              <div className="fd-approval-detail-head">
                <div>
                  <p className="eyebrow">Approved document</p>
                  <h2>
                    {DOCUMENT_LABELS[selectedDocument.documentType] ?? selectedDocument.documentType}
                    {selectedDocument.opportunityTitle ? ` · ${selectedDocument.opportunityTitle}` : ""}
                  </h2>
                </div>
                <span className="fd-approval-status status-approved">approved</span>
              </div>
              <dl className="fd-approval-meta">
                <div>
                  <dt>Organization</dt>
                  <dd>{selectedDocument.organization || "Not recorded"}</dd>
                </div>
                <div>
                  <dt>Action</dt>
                  <dd>{selectedDocument.action}</dd>
                </div>
                <div>
                  <dt>Destination</dt>
                  <dd>{selectedDocument.destination}</dd>
                </div>
                <div>
                  <dt>Document version</dt>
                  <dd>Revision {selectedDocument.revision}</dd>
                </div>
                <div>
                  <dt>Approved</dt>
                  <dd>{formatDate(selectedDocument.approvedAt)}</dd>
                </div>
                <div>
                  <dt>Approved by</dt>
                  <dd>{selectedDocument.approvedBy}</dd>
                </div>
                <div className="is-wide">
                  <dt>Recorded source</dt>
                  <dd>{selectedDocument.source}</dd>
                </div>
                <div className="is-wide">
                  <dt>Exact content at approval</dt>
                  <dd>
                    <pre className="fd-approval-excerpt">{selectedDocument.contentExcerpt}</pre>
                  </dd>
                </div>
              </dl>
              <p className="fd-approval-note">
                This is the approval record for the document version. Export or Box upload results are recorded separately
                in Preparation Studio.
              </p>
              <Link
                href={
                  selectedDocument.opportunityId
                    ? `/workspace/preparation?opportunity=${encodeURIComponent(selectedDocument.opportunityId)}`
                    : "/workspace/preparation"
                }
                className="fd-text-link"
              >
                Open in Preparation Studio <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </>
          ) : (
            <div className="fd-inline-empty">
              <strong>Choose an approval to inspect it.</strong>
              <p>The exact plan, destination and recorded state appear here.</p>
            </div>
          )}
        </aside>
      </div>

      <Dialog
        open={Boolean(decision && selectedRun)}
        title={decision === "approve" ? "Approve this exact plan?" : "Reject this plan?"}
        onClose={() => {
          if (!busy) setDecision(null);
        }}
      >
        {decision && selectedRun ? (
          <>
            <p>
              <strong>{runTitle(selectedRun)}</strong> on{" "}
              {selectedRun.trackIds.map(trackName).join(", ") || "no selected track"}.
            </p>
            <p className="small muted">
              {decision === "approve"
                ? "This queues the listed steps for execution. It does not claim that any step has completed."
                : "This withdraws the plan. No new steps will be queued."}
            </p>
            <ol className="fd-plan-steps">
              {selectedRun.plan.steps.map((step, index) => (
                <li key={`${step.tool}-${index}`}>
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  <div>
                    <strong>{step.tool.replaceAll("_", " ")}</strong>
                  </div>
                </li>
              ))}
            </ol>
            {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
            <div className="dialog-actions">
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setDecision(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={applyDecision}>
                {busy ? "Saving…" : decision === "approve" ? "Approve plan" : "Reject plan"}
              </button>
            </div>
          </>
        ) : null}
      </Dialog>
    </div>
  );
}
