"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Panel, PanelBody, PanelHeader, StatusBadge } from "@/components/ui";
import { ApiRequestError, mutateJson, readJson } from "@/lib/client-api";

type TrackType = "career" | "client" | "project";
type DocumentType =
  | "resume"
  | "cover_letter"
  | "application_answers"
  | "company_brief"
  | "outreach"
  | "discovery_questions"
  | "follow_up"
  | "proposal";

interface OpportunitySummary {
  id: string;
  title: string;
  type: TrackType;
  organization?: string | null;
}

interface PacketClaim {
  factId: string;
  label: string;
  value: string;
  evidenceItemId: string;
  evidenceFileId: string;
  boxFileId: string;
  boxVersion: string;
  reason: string;
  matchedRequirement: string | null;
}

interface Packet {
  id: string;
  opportunityId: string;
  version: number;
  documentTypes: DocumentType[];
  claims: PacketClaim[];
  gaps: Array<{ requirement: string; reason: string }>;
  requirements: string[];
  reason: string;
  updatedAt: string;
}

interface Profile {
  updatedAt: string;
  aiProcessingConsent: boolean;
}

interface DocumentRevision {
  version: number;
  content: string;
  status: string;
  createdAt: string;
  contentHash: string;
}

interface Approval {
  id: string;
  revision: number;
  destination: string;
  action: "export" | "save_box";
  approvedAt: string;
  payloadHash: string;
}

interface BoxUpload {
  id: string;
  revision: number;
  destinationFolderId: string;
  filename: string;
  status: string;
  boxFileId: string | null;
  boxVersion: string | null;
  errorCode: string | null;
  updatedAt: string;
}

interface GeneratedDocument {
  id: string;
  opportunityId: string;
  packetId: string | null;
  type: DocumentType;
  revision: number;
  content: string;
  status: string;
  updatedAt: string;
  currentRevision: DocumentRevision;
  approvals: Approval[];
  uploads: BoxUpload[];
}

interface OpportunityPreparation {
  opportunity: OpportunitySummary;
  packets: Packet[];
  documents: GeneratedDocument[];
  profile: Profile | null;
}

interface ConsentShape {
  allowedFolderIds?: string[];
}

const DOCUMENT_LABELS: Record<DocumentType, string> = {
  resume: "Resume",
  cover_letter: "Cover letter",
  application_answers: "Application answers",
  company_brief: "Company brief",
  outreach: "Outreach",
  discovery_questions: "Discovery questions",
  follow_up: "Follow-up",
  proposal: "Proposal",
};

function typesForTrack(track: TrackType): DocumentType[] {
  if (track === "client") return ["company_brief", "outreach", "discovery_questions", "follow_up", "proposal"];
  if (track === "project") return ["proposal"];
  return ["resume", "cover_letter", "application_answers"];
}

function friendlyError(error: unknown): string {
  if (error instanceof ApiRequestError) return error.message;
  return "Something went wrong. Your work in this form has not been replaced.";
}

function formatWhen(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

async function downloadExport(document: GeneratedDocument, format: "txt" | "docx"): Promise<void> {
  const csrfResponse = await fetch("/api/auth/csrf", { cache: "no-store" });
  const csrf = (await csrfResponse.json()) as { csrfToken?: string };
  if (!csrfResponse.ok || !csrf.csrfToken) throw new ApiRequestError(500, "CSRF_UNAVAILABLE", "Unable to start the export.");
  const response = await fetch(`/api/documents/${document.id}/export`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf.csrfToken },
    body: JSON.stringify({ format, expectedRevision: document.revision }),
    cache: "no-store",
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
    throw new ApiRequestError(
      response.status,
      payload?.error?.code ?? "EXPORT_FAILED",
      payload?.error?.message ?? "The export could not be completed.",
    );
  }
  const blob = await response.blob();
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? `prospect-radar.${format}`;
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement("a");
  link.href = url;
  link.download = filename;
  window.document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function PreparationStudio() {
  const [opportunities, setOpportunities] = useState<OpportunitySummary[]>([]);
  const [opportunityId, setOpportunityId] = useState("");
  const [preparation, setPreparation] = useState<OpportunityPreparation | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [selectedPacketId, setSelectedPacketId] = useState("");
  const [packetTypes, setPacketTypes] = useState<DocumentType[]>([]);
  const [claimSelection, setClaimSelection] = useState<string[]>([]);
  const [generationType, setGenerationType] = useState<DocumentType>("resume");
  const [document, setDocument] = useState<GeneratedDocument | null>(null);
  const [revisions, setRevisions] = useState<DocumentRevision[]>([]);
  const [draftText, setDraftText] = useState("");
  const [reviewNote, setReviewNote] = useState("");
  const [exportFormat, setExportFormat] = useState<"txt" | "docx">("txt");
  const [boxFolders, setBoxFolders] = useState<string[]>([]);
  const [boxFolderId, setBoxFolderId] = useState("");
  const loadSequence = useRef(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const selectedOpportunity = opportunities.find((item) => item.id === opportunityId) ?? null;
  const selectedPacket = preparation?.packets.find((packet) => packet.id === selectedPacketId) ?? null;
  const allowedTypes = selectedOpportunity ? typesForTrack(selectedOpportunity.type) : [];
  const exportDestination = `export:${exportFormat}`;
  const boxDestination = `box:${boxFolderId}`;
  const currentApprovals = useMemo(
    () => document?.approvals.filter((approval) => approval.revision === document.revision) ?? [],
    [document],
  );

  const loadOpportunity = useCallback(async (id: string) => {
    if (!id) return false;
    const sequence = ++loadSequence.current;
    const data = await readJson<OpportunityPreparation>(`/api/opportunities/${id}/prepare`);
    if (sequence !== loadSequence.current) return false;
    setPreparation(data);
    setProfile(data.profile);
    setSelectedPacketId((current) =>
      data.packets.some((packet) => packet.id === current) ? current : (data.packets[0]?.id ?? ""),
    );
    setOpportunityId(id);
    return true;
  }, []);

  const refresh = useCallback(async () => {
    if (!opportunityId) return;
    setBusy(true);
    setError("");
    try {
      await loadOpportunity(opportunityId);
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }, [loadOpportunity, opportunityId]);

  useEffect(() => {
    let active = true;
    async function start() {
      try {
        const [opportunityPage, box] = await Promise.all([
          readJson<{ items: OpportunitySummary[] }>("/api/opportunities?limit=100"),
          readJson<{ consent: ConsentShape | null }>("/api/box/workspace"),
        ]);
        if (!active) return;
        setOpportunities(opportunityPage.items);
        setBoxFolders(box.consent?.allowedFolderIds ?? []);
        setBoxFolderId(box.consent?.allowedFolderIds?.[0] ?? "");
        const requestedId = new URLSearchParams(window.location.search).get("opportunity");
        const first =
          (requestedId
            ? opportunityPage.items.find((item) => item.id === requestedId)
            : null) ?? opportunityPage.items[0];
        if (first) {
          setOpportunityId(first.id);
          await loadOpportunity(first.id);
        }
      } catch (caught) {
        if (active) setError(friendlyError(caught));
      }
    }
    void start();
    return () => {
      active = false;
    };
  }, [loadOpportunity]);

  useEffect(() => {
    if (!selectedOpportunity) {
      setPacketTypes([]);
      setGenerationType("resume");
      return;
    }
    setPacketTypes(typesForTrack(selectedOpportunity.type));
    setGenerationType(typesForTrack(selectedOpportunity.type)[0]);
  }, [selectedOpportunity]);

  useEffect(() => {
    setClaimSelection(selectedPacket?.claims.map((claim) => claim.evidenceItemId) ?? []);
  }, [selectedPacket]);

  async function changeOpportunity(id: string) {
    setOpportunityId(id);
    setSelectedPacketId("");
    setDocument(null);
    setError("");
    setNotice("");
    if (!id) {
      setPreparation(null);
      return;
    }
    setBusy(true);
    try {
      await loadOpportunity(id);
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function toggleConsent(checked: boolean) {
    if (!profile) return;
    setError("");
    setBusy(true);
    try {
      const data = await mutateJson<{ profile: Profile }>("/api/profile", "PATCH", {
        aiProcessingConsent: checked,
        expectedVersion: profile.updatedAt,
      });
      setProfile(data.profile);
      setPreparation((current) => (current ? { ...current, profile: data.profile } : current));
      setNotice(checked
        ? "Model processing is allowed for confirmed packet evidence."
        : "Model processing is off. Packets and manual drafts remain available.");
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function createPacket() {
    if (!opportunityId || packetTypes.length === 0) return;
    setError("");
    setBusy(true);
    try {
      const data = await mutateJson<{ packet: Packet }>(`/api/opportunities/${opportunityId}/prepare`, "POST", {
        action: "create_packet",
        documentTypes: packetTypes,
      });
      await refresh();
      setSelectedPacketId(data.packet.id);
      setNotice(`Evidence packet version ${data.packet.version} prepared. Review its unsupported requirements before drafting.`);
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function updatePacketSelection() {
    if (!selectedPacket) return;
    setError("");
    setBusy(true);
    try {
      const data = await mutateJson<{ packet: Packet }>(`/api/opportunities/${opportunityId}/prepare`, "POST", {
        action: "update_packet",
        packetId: selectedPacket.id,
        expectedVersion: selectedPacket.version,
        selectedEvidenceIds: claimSelection,
      });
      await refresh();
      setSelectedPacketId(data.packet.id);
      setNotice(`Packet version ${data.packet.version} keeps only the selected evidence.`);
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function draftFromPacket(mode: "generate" | "manual_draft") {
    if (!selectedPacket) return;
    setError("");
    setBusy(true);
    try {
      const data = await mutateJson<{ document: GeneratedDocument }>(
        `/api/opportunities/${opportunityId}/prepare`,
        "POST",
        {
          action: mode,
          packetId: selectedPacket.id,
          documentType: generationType,
        },
      );
      setDocument(data.document);
      setRevisions([data.document.currentRevision]);
      setDraftText(data.document.content);
      setNotice(mode === "manual_draft"
        ? "Editable source-based draft created. Model processing was not used."
        : `Model draft created from packet version ${selectedPacket.version}. Review every claim before approval.`);
      await refresh();
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function openDocument(id: string) {
    setError("");
    setBusy(true);
    try {
      const data = await readJson<{ document: GeneratedDocument; revisions: DocumentRevision[] }>(
        `/api/documents/${id}`,
      );
      setDocument(data.document);
      setDraftText(data.document.content);
      setRevisions(data.revisions);
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function saveRevision() {
    if (!document) return;
    setError("");
    setBusy(true);
    try {
      const data = await mutateJson<{ document: GeneratedDocument; revisions: DocumentRevision[] }>(
        `/api/documents/${document.id}`,
        "PATCH",
        { content: draftText, expectedRevision: document.revision },
      );
      setDocument(data.document);
      setDraftText(data.document.content);
      setRevisions(data.revisions);
      setNotice(`Saved revision ${data.document.revision}. Earlier approvals no longer match this text.`);
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function markReviewed() {
    if (!document) return;
    setError("");
    setBusy(true);
    try {
      const data = await mutateJson<{ document: GeneratedDocument }>(
        `/api/documents/${document.id}/review`,
        "POST",
        { expectedRevision: document.revision, note: reviewNote || undefined },
      );
      setDocument(data.document);
      setNotice(`Revision ${data.document.revision} marked reviewed. Review is not approval or submission.`);
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function approve(action: "export" | "save_box", destination: string) {
    if (!document) return;
    setError("");
    setBusy(true);
    try {
      await mutateJson(`/api/documents/${document.id}/approve`, "POST", {
        expectedRevision: document.revision,
        destination,
        action,
      });
      const data = await readJson<{ document: GeneratedDocument; revisions: DocumentRevision[] }>(
        `/api/documents/${document.id}`,
      );
      setDocument(data.document);
      setRevisions(data.revisions);
      setNotice(`Approved revision ${data.document.revision} for ${destination}. This is not a submission.`);
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function runExport() {
    if (!document) return;
    setError("");
    setBusy(true);
    try {
      await downloadExport(document, exportFormat);
      setNotice(`Exported revision ${document.revision} as ${exportFormat}. No application or outreach was submitted.`);
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function saveToBox(reconcile = false) {
    if (!document || !boxFolderId) return;
    setError("");
    setBusy(true);
    try {
      const data = await mutateJson<{ upload: BoxUpload; message: string }>(
        `/api/documents/${document.id}/save-box`,
        "POST",
        { revision: document.revision, destinationFolderId: boxFolderId, reconcile },
      );
      setNotice(data.message);
      const fresh = await readJson<{ document: GeneratedDocument; revisions: DocumentRevision[] }>(
        `/api/documents/${document.id}`,
      );
      setDocument(fresh.document);
      setRevisions(fresh.revisions);
    } catch (caught) {
      setError(friendlyError(caught));
      if (document) {
        const fresh = await readJson<{ document: GeneratedDocument; revisions: DocumentRevision[] }>(
          `/api/documents/${document.id}`,
        ).catch(() => null);
        if (fresh) {
          setDocument(fresh.document);
          setRevisions(fresh.revisions);
        }
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-stack fd-preparation" aria-label="Preparation Studio">
      <div aria-live="polite">
        {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
        {notice ? <div className="alert alert-success" role="status">{notice}</div> : null}
      </div>

      <Panel>
        <PanelHeader
          title="1. Opportunity and processing choice"
          description="Private material stays in this workspace. Choose what may be processed before drafting."
          action={<Button onClick={() => void refresh()} disabled={busy || !opportunityId}>Refresh packet data</Button>}
        />
        <PanelBody className="stack">
          <label className="field">
            <span className="field-label">Opportunity</span>
            <select
              className="field-input"
              value={opportunityId}
              onChange={(event) => void changeOpportunity(event.target.value)}
              disabled={busy}
            >
              <option value="">Choose an opportunity</option>
              {opportunities.map((opportunity) => (
                <option key={opportunity.id} value={opportunity.id}>
                  {opportunity.title} — {opportunity.type}
                </option>
              ))}
            </select>
          </label>
          {profile ? (
            <label className="field" style={{ display: "flex", gap: "0.75rem", alignItems: "flex-start" }}>
              <input
                type="checkbox"
                checked={profile.aiProcessingConsent}
                disabled={busy}
                onChange={(event) => void toggleConsent(event.target.checked)}
              />
              <span>
                <strong>Allow confirmed packet evidence to be processed by the configured model for drafting.</strong>
                <span className="field-hint" style={{ display: "block" }}>
                  Off by default. Without this, packets and manual source-based drafts still work. Only confirmed facts
                  selected in the packet are sent; Box credentials and unrelated evidence are not.
                </span>
              </span>
            </label>
          ) : (
            <p className="field-hint">Complete profile setup before using model generation.</p>
          )}
          {selectedOpportunity && preparation ? (
            <p className="small muted">
              Deadline: {selectedOpportunity.type} track · {preparation.packets.length} packet versions ·{" "}
              {preparation.documents.length} drafts in this opportunity.
            </p>
          ) : null}
        </PanelBody>
      </Panel>

      {selectedOpportunity ? (
        <Panel>
          <PanelHeader
            title="2. Evidence packet"
            description="Build a versioned selection from confirmed facts with source records, then review unsupported requirements."
          />
          <PanelBody className="stack">
            <fieldset className="field">
              <legend className="field-label">Document types for the new packet</legend>
              <div className="row" style={{ flexWrap: "wrap", gap: "0.75rem" }}>
                {allowedTypes.map((type) => (
                  <label key={type} className="row" style={{ gap: "0.35rem" }}>
                    <input
                      type="checkbox"
                      checked={packetTypes.includes(type)}
                      onChange={(event) =>
                        setPacketTypes((current) =>
                          event.target.checked
                            ? [...current, type]
                            : current.filter((item) => item !== type),
                        )
                      }
                    />
                    {DOCUMENT_LABELS[type]}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="row">
              <Button variant="primary" onClick={() => void createPacket()} disabled={busy || packetTypes.length === 0}>
                Prepare evidence packet
              </Button>
              <span className="field-hint">Reusing an earlier packet re-evaluates the current opportunity requirements.</span>
            </div>

            {preparation?.packets.length ? (
              <div className="stack-sm" aria-label="Packet versions">
                {preparation.packets.map((packet) => (
                  <button
                    key={packet.id}
                    type="button"
                    className="btn btn-secondary"
                    aria-pressed={packet.id === selectedPacketId}
                    onClick={() => {
                      setSelectedPacketId(packet.id);
                      setGenerationType(packet.documentTypes[0] ?? allowedTypes[0] ?? "resume");
                    }}
                  >
                    Version {packet.version} · {packet.claims.length} evidence claims · {packet.gaps.length} gaps ·{" "}
                    {formatWhen(packet.updatedAt)}
                  </button>
                ))}
              </div>
            ) : (
              <p className="small muted">No packet exists for this opportunity yet.</p>
            )}

            {selectedPacket ? (
              <div className="stack">
                <div className="panel">
                  <PanelHeader
                    level={3}
                    title={`Packet version ${selectedPacket.version}`}
                    description={`${selectedPacket.reason} ${selectedPacket.requirements.length} requirement(s) evaluated.`}
                  />
                  <PanelBody className="stack">
                    <fieldset className="field">
                      <legend className="field-label">Selected confirmed evidence</legend>
                      {selectedPacket.claims.length === 0 ? (
                        <p className="small muted">No confirmed evidence matches yet. Add confirmed facts in Evidence.</p>
                      ) : (
                        <div className="stack-sm">
                          {selectedPacket.claims.map((claim) => (
                            <label key={`${claim.factId}-${claim.evidenceItemId}`} className="row" style={{ alignItems: "flex-start", gap: "0.6rem" }}>
                              <input
                                type="checkbox"
                                checked={claimSelection.includes(claim.evidenceItemId)}
                                onChange={(event) =>
                                  setClaimSelection((current) =>
                                    event.target.checked
                                      ? [...new Set([...current, claim.evidenceItemId])]
                                      : current.filter((id) => id !== claim.evidenceItemId),
                                  )
                                }
                              />
                              <span>
                                <strong>{claim.label}:</strong> {claim.value}
                                <span className="field-hint" style={{ display: "block" }}>
                                  {claim.reason} · Box file {claim.boxFileId} version {claim.boxVersion}
                                </span>
                              </span>
                            </label>
                          ))}
                        </div>
                      )}
                    </fieldset>
                    <div className="row">
                      <Button onClick={() => void updatePacketSelection()} disabled={busy}>
                        Save evidence selection as a new packet version
                      </Button>
                    </div>
                    {selectedPacket.gaps.length ? (
                      <div className="field-error" role="note">
                        <strong>Unsupported requirements — do not fill these with invented claims:</strong>
                        <ul>
                          {selectedPacket.gaps.map((gap) => (
                            <li key={`${gap.requirement}-${gap.reason}`}>{gap.requirement}: {gap.reason}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </PanelBody>
                </div>

                <div className="row" style={{ flexWrap: "wrap" }}>
                  <label className="field">
                    <span className="field-label">Draft type</span>
                    <select
                      className="field-input"
                      value={generationType}
                      onChange={(event) => setGenerationType(event.target.value as DocumentType)}
                    >
                      {(selectedPacket.documentTypes.length ? selectedPacket.documentTypes : allowedTypes).map((type) => (
                        <option key={type} value={type}>{DOCUMENT_LABELS[type]}</option>
                      ))}
                    </select>
                  </label>
                  <Button
                    variant="primary"
                    onClick={() => void draftFromPacket("generate")}
                    disabled={busy || selectedPacket.claims.length === 0}
                  >
                    Generate grounded draft with model
                  </Button>
                  <Button onClick={() => void draftFromPacket("manual_draft")} disabled={busy}>
                    Create editable manual draft
                  </Button>
                </div>
                <p className="field-hint">
                  Model drafting requires processing consent and a connected model. If either is unavailable, no draft is
                  fabricated; use the editable manual draft instead.
                </p>
              </div>
            ) : null}
          </PanelBody>
        </Panel>
      ) : null}

      {preparation?.documents.length ? (
        <Panel>
          <PanelHeader title="3. Drafts and immutable revisions" description="Open a draft to edit, review, approve, export, or save a copy to Box." />
          <PanelBody>
            <div className="stack-sm">
              {preparation.documents.map((item) => (
                <div key={item.id} className="row row-between">
                  <span>
                    <strong>{DOCUMENT_LABELS[item.type]}</strong> · revision {item.revision}{" "}
                    <StatusBadge>{item.status}</StatusBadge>
                    <span className="field-hint" style={{ display: "block" }}>Updated {formatWhen(item.updatedAt)}</span>
                  </span>
                  <Button onClick={() => void openDocument(item.id)} disabled={busy} aria-label={`Open ${DOCUMENT_LABELS[item.type]} revision ${item.revision}`}>
                    Open draft
                  </Button>
                </div>
              ))}
            </div>
          </PanelBody>
        </Panel>
      ) : null}

      {document ? (
        <Panel>
          <PanelHeader
            title={`4. Edit ${DOCUMENT_LABELS[document.type]} — revision ${document.revision}`}
            description="Saving creates a new immutable revision. Review and approval always apply to this exact text and destination."
          />
          <PanelBody className="stack">
            <label className="field">
              <span className="field-label">Document text</span>
              <textarea
                className="field-input"
                aria-label="Document text"
                rows={18}
                value={draftText}
                onChange={(event) => setDraftText(event.target.value)}
                disabled={busy}
              />
              <span className="field-hint">Keep evidence citations factual. Remove any unsupported claim before review.</span>
            </label>
            <div className="row" style={{ flexWrap: "wrap" }}>
              <Button variant="primary" onClick={() => void saveRevision()} disabled={busy || draftText.trim() === document.content.trim()}>
                Save as revision {document.revision + 1}
              </Button>
              <span className="small muted">Current status: {document.status}</span>
            </div>

            <div className="stack">
              <label className="field">
                <span className="field-label">Review note (optional)</span>
                <input
                  className="field-input"
                  value={reviewNote}
                  onChange={(event) => setReviewNote(event.target.value)}
                  maxLength={2000}
                  placeholder="What did you verify?"
                />
              </label>
              <div className="row">
                <Button onClick={() => void markReviewed()} disabled={busy}>
                  Mark revision {document.revision} reviewed
                </Button>
              </div>
            </div>

            <div className="panel">
              <PanelHeader level={3} title="Approve an exact action" description="Approval does not submit, send, or publish anything." />
              <PanelBody className="stack">
                <div className="row" style={{ flexWrap: "wrap" }}>
                  <label className="field">
                    <span className="field-label">Export format</span>
                    <select
                      className="field-input"
                      value={exportFormat}
                      onChange={(event) => setExportFormat(event.target.value as "txt" | "docx")}
                    >
                      <option value="txt">Plain text</option>
                      <option value="docx">Word document</option>
                    </select>
                  </label>
                  <Button
                    onClick={() => void approve("export", exportDestination)}
                    disabled={busy}
                    aria-label={`Approve revision ${document.revision} for ${exportDestination}`}
                  >
                    Approve {exportDestination}
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => void runExport()}
                    disabled={busy || !currentApprovals.some((approval) => approval.action === "export" && approval.destination === exportDestination)}
                  >
                    Export approved {exportFormat.toUpperCase()}
                  </Button>
                </div>
                <p className="field-hint">
                  Approval payload: this document&apos;s revision {document.revision}, exact text, content hash{" "}
                  {document.currentRevision.contentHash.slice(0, 12)}…, action export, destination {exportDestination}.
                </p>

                {boxFolders.length ? (
                  <div className="row" style={{ flexWrap: "wrap" }}>
                    <label className="field">
                      <span className="field-label">Authorized Box folder</span>
                      <select
                        className="field-input"
                        value={boxFolderId}
                        onChange={(event) => setBoxFolderId(event.target.value)}
                      >
                        {boxFolders.map((folder) => <option key={folder} value={folder}>{folder}</option>)}
                      </select>
                    </label>
                    <Button
                      onClick={() => void approve("save_box", boxDestination)}
                      disabled={busy || !boxFolderId}
                      aria-label={`Approve revision ${document.revision} for save to Box folder ${boxFolderId}`}
                    >
                      Approve save to Box
                    </Button>
                    <Button
                      variant="primary"
                      onClick={() => void saveToBox(false)}
                      disabled={busy || !boxFolderId || !currentApprovals.some((approval) => approval.action === "save_box" && approval.destination === boxDestination)}
                    >
                      Save approved copy to Box
                    </Button>
                  </div>
                ) : (
                  <p className="field-hint">No Box folder is authorized. Connect Box and choose a folder in Settings first.</p>
                )}
                <p className="field-hint">
                  Box writes use a new revision-specific filename and never overwrite source evidence. If an upload outcome
                  is uncertain, the app checks Box before any retry.
                </p>

                {document.uploads.length ? (
                  <div className="stack-sm">
                    {document.uploads.slice(0, 3).map((upload) => (
                      <div key={upload.id} className="row row-between">
                        <span>
                          <strong>Box save</strong> · revision {upload.revision} · {upload.status}{" "}
                          <span className="field-hint">Folder {upload.destinationFolderId}</span>
                          {upload.boxFileId ? (
                            <span className="field-hint" style={{ display: "block" }}>
                              File {upload.boxFileId}, version {upload.boxVersion}
                            </span>
                          ) : null}
                        </span>
                        {upload.status === "uncertain" || upload.status === "failed" ? (
                          <Button
                            onClick={() => void saveToBox(true)}
                            disabled={busy}
                            aria-label={`Check Box and reconcile revision ${upload.revision}`}
                          >
                            Check Box and reconcile
                          </Button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
              </PanelBody>
            </div>

            <details>
              <summary>Approval and revision history</summary>
              <div className="stack-sm" style={{ marginTop: "0.75rem" }}>
                {document.approvals.slice(0, 8).map((approval) => (
                  <p key={approval.id} className="small">
                    Approved revision {approval.revision} for {approval.action} to {approval.destination} at{" "}
                    {formatWhen(approval.approvedAt)} · payload {approval.payloadHash.slice(0, 12)}…
                  </p>
                ))}
                {revisions.slice().reverse().map((revision) => (
                  <details key={revision.version}>
                    <summary>
                      Revision {revision.version} · {revision.status} · {formatWhen(revision.createdAt)}
                    </summary>
                    <pre style={{ whiteSpace: "pre-wrap" }}>{revision.content}</pre>
                  </details>
                ))}
              </div>
            </details>
          </PanelBody>
        </Panel>
      ) : null}
    </div>
  );
}
