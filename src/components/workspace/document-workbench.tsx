"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, FilePlus2, Save } from "lucide-react";
import { documentLabel, formatDateTime } from "@/lib/workspace-format";

type DocumentItem = {
  id: string;
  type: string;
  status: string;
  revision: number;
  content: string;
  opportunityId: string | null;
  opportunityTitle: string | null;
  factCount: number;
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
}: {
  initialDocuments: DocumentItem[];
  opportunities: OpportunityOption[];
  mode: "preparation" | "approvals";
}) {
  const router = useRouter();
  const pending = initialDocuments.filter((document) => document.status !== "approved");
  const documents = mode === "approvals" ? pending : initialDocuments;
  const [selectedId, setSelectedId] = useState<string>(documents[0]?.id ?? "");
  const [content, setContent] = useState(documents[0]?.content ?? "");
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [documentType, setDocumentType] = useState("cover_letter");
  const [opportunityId, setOpportunityId] = useState(opportunities[0]?.id ?? "");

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

  async function saveDocument(action: "save" | "approve") {
    if (!selected || pendingAction) return;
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
          : { action, note: "Approved in the Field Desk" };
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
      setMessage(action === "approve" ? "Document approved." : "Draft saved as a new revision.");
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
            <span className="badge">{documents.length} documents</span>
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
                  {selected.opportunityTitle ?? "Workspace document"} · {selected.factCount} linked facts · updated {formatDateTime(selected.updatedAt)}
                </p>
              ) : null}
            </div>
            {selected ? <span className="badge">{selected.status.replaceAll("_", " ")}</span> : null}
          </div>
          <div className="panel-body stack-sm">
            {selected ? (
              <>
                <label className="fd-control">
                  <span>Editable content</span>
                  <textarea
                    className="pg-document-content"
                    rows={22}
                    value={content}
                    onChange={(event) => setContent(event.target.value)}
                    aria-label="Document content"
                  />
                </label>
                {error ? <p className="form-error" role="alert">{error}</p> : null}
                {message ? <p className="form-success" role="status">{message}</p> : null}
                <div className="fd-page-actions">
                  <button
                    className="btn"
                    type="button"
                    disabled={pendingAction !== null}
                    onClick={() => void saveDocument("save")}
                  >
                    <Save size={15} aria-hidden="true" />
                    {pendingAction === "save" ? "Saving..." : "Save draft"}
                  </button>
                  <button
                    className="btn btn-primary"
                    type="button"
                    disabled={pendingAction !== null}
                    onClick={() => void saveDocument("approve")}
                  >
                    <Check size={16} aria-hidden="true" />
                    {pendingAction === "approve" ? "Approving..." : "Approve document"}
                  </button>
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
