"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, FilePlus2, History, MessageSquare, Save, X } from "lucide-react";
import { documentLabel, formatDateTime } from "@/lib/workspace-format";

type DocumentRevision = {
  id: string;
  version: number;
  status: string;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
};

type DocumentItem = {
  id: string;
  type: string;
  status: string;
  revision: number;
  content: string;
  opportunityId: string | null;
  opportunityTitle: string | null;
  factCount: number;
  facts: Array<{ id: string; key: string; type: string }>;
  revisions: DocumentRevision[];
  createdAt: string;
  updatedAt: string;
};

type OpportunityOption = {
  id: string;
  title: string;
  organization: string | null;
};

async function csrfToken(): Promise<string | null> {
  const response = await fetch("/api/auth/csrf", { cache: "no-store" });
  if (!response.ok) return null;
  const data = (await response.json()) as { csrfToken?: unknown };
  return typeof data.csrfToken === "string" ? data.csrfToken : null;
}

export function DocumentWorkbench({
  initialDocuments,
  opportunities,
  mode,
  initialOpportunityId,
}: {
  initialDocuments: DocumentItem[];
  opportunities: OpportunityOption[];
  mode: "preparation" | "approvals";
  initialOpportunityId?: string;
}) {
  const router = useRouter();
  const pending = initialDocuments.filter(
    (document) =>
      document.status === "draft" ||
      document.status === "pending_approval" ||
      document.status === "changes_requested",
  );
  const documents = mode === "approvals" ? pending : initialDocuments;
  const [selectedId, setSelectedId] = useState<string>(documents[0]?.id ?? "");
  const [content, setContent] = useState(documents[0]?.content ?? "");
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [documentType, setDocumentType] = useState("cover_letter");
  const [opportunityId, setOpportunityId] = useState(
    initialOpportunityId && opportunities.some((item) => item.id === initialOpportunityId)
      ? initialOpportunityId
      : opportunities[0]?.id ?? "",
  );
  const [approvalNote, setApprovalNote] = useState("");

  useEffect(() => {
    const selected = documents.find((document) => document.id === selectedId) ?? documents[0];
    if (!selected) {
      setSelectedId("");
      setContent("");
      return;
    }
    if (selected.id !== selectedId) setSelectedId(selected.id);
    setContent(selected.content);
  }, [documents, selectedId]);

  useEffect(() => {
    if (!opportunityId && opportunities[0]) setOpportunityId(opportunities[0].id);
  }, [opportunities, opportunityId]);

  const selected = documents.find((document) => document.id === selectedId) ?? null;

  function choose(documentId: string) {
    setSelectedId(documentId);
    setMessage("");
    setError("");
  }

  async function saveDocument(
    action: "save" | "approve" | "reject" | "request_changes",
  ) {
    if (!selected || pendingAction) return;
    if (
      (action === "reject" || action === "request_changes") &&
      !approvalNote.trim()
    ) {
      setError("Add a reason before rejecting or requesting changes.");
      return;
    }
    setPendingAction(action);
    setMessage("");
    setError("");
    try {
      const token = await csrfToken();
      if (!token) {
        setError("The form expired. Reload and try again.");
        return;
      }
      const body =
        action === "save"
          ? { action, content }
          : { action, revision: selected.revision, note: approvalNote.trim() || undefined };
      const response = await fetch(`/api/documents/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
        body: JSON.stringify(body),
      });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
      if (!response.ok) {
        setError(typeof data?.error === "string" ? data.error : "Unable to update this document.");
        return;
      }
      setMessage(
        action === "approve"
          ? `Revision ${selected.revision} approved.`
          : action === "reject"
            ? `Revision ${selected.revision} rejected.`
            : action === "request_changes"
              ? `Changes requested for revision ${selected.revision}.`
              : "Draft saved as a new revision.",
      );
      if (action !== "save") setApprovalNote("");
      router.refresh();
    } catch {
      setError("Unable to update this document.");
    } finally {
      setPendingAction(null);
    }
  }

  async function createDocument(event: React.FormEvent) {
    event.preventDefault();
    if (pendingAction || !opportunityId) return;
    setPendingAction("create");
    setMessage("");
    setError("");
    try {
      const token = await csrfToken();
      if (!token) {
        setError("The form expired. Reload and try again.");
        return;
      }
      const response = await fetch("/api/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
        body: JSON.stringify({ documentType, opportunityId }),
      });
      const data = (await response.json().catch(() => null)) as {
        error?: unknown;
        document?: { id: string; content?: string };
      } | null;
      if (!response.ok) {
        setError(typeof data?.error === "string" ? data.error : "Unable to create the draft.");
        return;
      }
      setMessage("Manual draft created from confirmed facts.");
      if (data?.document?.id) {
        setSelectedId(data.document.id);
        setContent(data.document.content ?? "");
      }
      router.refresh();
    } catch {
      setError("Unable to create the draft.");
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <div className="pg-document-workbench">
      {mode === "preparation" ? (
        <section className="panel" aria-labelledby="new-draft-heading">
          <div className="panel-header">
            <div>
              <p className="eyebrow">Evidence-grounded draft</p>
              <h2 id="new-draft-heading">Prepare a new document</h2>
            </div>
            <FilePlus2 size={18} className="muted" aria-hidden="true" />
          </div>
          <form className="panel-body pg-new-draft-form" onSubmit={createDocument}>
            <label className="fd-control">
              <span>Opportunity</span>
              <select value={opportunityId} onChange={(event) => setOpportunityId(event.target.value)}>
                {opportunities.map((opportunity) => (
                  <option key={opportunity.id} value={opportunity.id}>
                    {opportunity.title} — {opportunity.organization ?? "Independent"}
                  </option>
                ))}
              </select>
            </label>
            <label className="fd-control">
              <span>Document type</span>
              <select value={documentType} onChange={(event) => setDocumentType(event.target.value)}>
                <option value="cover_letter">Cover letter</option>
                <option value="resume">CV</option>
                <option value="proposal">Proposal</option>
                <option value="portfolio">Portfolio</option>
                <option value="case_study">Case study</option>
              </select>
            </label>
            <button className="btn btn-primary" type="submit" disabled={pendingAction !== null || !opportunityId}>
              {pendingAction === "create" ? "Preparing..." : "Create draft"}
            </button>
          </form>
          <div className="panel-body pg-note">
            New drafts include only confirmed facts. You can edit the narrative, but the source
            stays attached to the document.
          </div>
        </section>
      ) : null}

      <div className="pg-document-grid">
        <section className="panel pg-document-queue" aria-labelledby="document-queue-heading">
          <div className="panel-header">
            <div>
              <p className="eyebrow">{mode === "approvals" ? "Approval queue" : "Document library"}</p>
              <h2 id="document-queue-heading">
                {mode === "approvals" ? "Waiting for a decision" : "Prepared documents"}
              </h2>
            </div>
            <span className="badge">
              {documents.length} {documents.length === 1 ? "document" : "documents"}
            </span>
          </div>
          <div className="panel-body pg-document-list">
            {documents.length === 0 ? (
              <p className="muted">
                {mode === "approvals"
                  ? "No documents are waiting for approval."
                  : "No documents prepared yet. Create a draft from the form above."}
              </p>
            ) : (
              documents.map((document) => (
                <button
                  key={document.id}
                  type="button"
                  className={`pg-document-queue-item${document.id === selectedId ? " is-selected" : ""}`}
                  onClick={() => choose(document.id)}
                  aria-pressed={document.id === selectedId}
                >
                  <span>
                    <strong>{documentLabel(document.type)}</strong>
                    <span className="muted small">
                      {document.opportunityTitle ?? "Workspace document"} · rev {document.revision}
                    </span>
                  </span>
                  <span className="badge">{document.status.replaceAll("_", " ")}</span>
                </button>
              ))
            )}
          </div>
        </section>

        <section className="panel pg-document-editor" aria-labelledby="document-editor-heading">
          <div className="panel-header">
            <div>
              <p className="eyebrow">Document</p>
              <h2 id="document-editor-heading">
                {selected ? documentLabel(selected.type) : "Select a document"}
              </h2>
              {selected ? (
                <p className="muted small">
                  {selected.opportunityTitle ?? "Workspace document"} · {selected.factCount} linked{" "}
                  {selected.factCount === 1 ? "fact" : "facts"} · updated {formatDateTime(selected.updatedAt)}
                </p>
              ) : null}
            </div>
            {selected ? <span className="badge">{selected.status.replaceAll("_", " ")}</span> : null}
          </div>
          <div className="panel-body stack-sm">
            {selected ? (
              <>
                <label className="fd-control">
                  <span>
                    {mode === "approvals"
                      ? `Revision ${selected.revision} — exact text awaiting your decision`
                      : "Editable content"}
                  </span>
                  <textarea
                    className="pg-document-content"
                    rows={22}
                    value={content}
                    readOnly={mode === "approvals"}
                    onChange={(event) => setContent(event.target.value)}
                    aria-label="Document content"
                  />
                </label>
                <div>
                  <h3 className="field-label">Evidence behind this revision</h3>
                  {selected.facts.length === 0 ? (
                    <p className="muted small">No confirmed profile facts are linked yet.</p>
                  ) : (
                    <div className="row">
                      {selected.facts.map((fact) => (
                        <span className="badge" key={fact.id}>{fact.key}</span>
                      ))}
                    </div>
                  )}
                </div>
                {mode === "approvals" ? (
                  <label className="fd-control">
                    <span>Review note (required to request changes or reject)</span>
                    <textarea
                      rows={2}
                      value={approvalNote}
                      maxLength={2000}
                      placeholder="Explain what you decided, or what needs to change"
                      onChange={(event) => setApprovalNote(event.target.value)}
                    />
                  </label>
                ) : null}
                {error ? <p className="form-error" role="alert">{error}</p> : null}
                {message ? <p className="form-success" role="status">{message}</p> : null}
                <div className="fd-page-actions">
                  {mode === "preparation" ? (
                    <>
                      <button
                        className="btn btn-primary"
                        type="button"
                        disabled={pendingAction !== null}
                        onClick={() => void saveDocument("save")}
                      >
                        <Save size={15} aria-hidden="true" />
                        {pendingAction === "save" ? "Saving..." : "Save draft"}
                      </button>
                      <Link className="btn" href="/workspace/approvals">
                        Open approval queue
                      </Link>
                    </>
                  ) : (
                    <>
                      <button
                        className="btn btn-primary"
                        type="button"
                        disabled={pendingAction !== null}
                        onClick={() => void saveDocument("approve")}
                      >
                        <Check size={16} aria-hidden="true" />
                        {pendingAction === "approve"
                          ? "Approving..."
                          : `Approve revision ${selected.revision}`}
                      </button>
                      <button
                        className="btn"
                        type="button"
                        disabled={pendingAction !== null}
                        onClick={() => void saveDocument("request_changes")}
                      >
                        <MessageSquare size={15} aria-hidden="true" />
                        {pendingAction === "request_changes"
                          ? "Sending..."
                          : "Request changes"}
                      </button>
                      <button
                        className="btn"
                        type="button"
                        disabled={pendingAction !== null}
                        onClick={() => void saveDocument("reject")}
                      >
                        <X size={15} aria-hidden="true" />
                        {pendingAction === "reject" ? "Rejecting..." : "Reject"}
                      </button>
                    </>
                  )}
                </div>
                <div>
                  <h3 className="field-label"><History size={15} aria-hidden="true" /> Revision history</h3>
                  {selected.revisions.length === 0 ? (
                    <p className="muted small">No revision history is recorded yet.</p>
                  ) : (
                    <ul className="plain-list">
                      {selected.revisions.map((revision) => (
                        <li key={revision.id} className="muted small">
                          <strong>Revision {revision.version}</strong> · {revision.status}
                          {" · "}created {formatDateTime(revision.createdAt)}
                          {revision.reviewedAt
                            ? ` · reviewed ${formatDateTime(revision.reviewedAt)}`
                            : ""}
                          {revision.reviewNote ? ` · ${revision.reviewNote}` : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            ) : (
              <div className="empty-state pg-empty">
                <strong>Nothing selected</strong>
                <p>Choose a document from the library to review or edit it.</p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
