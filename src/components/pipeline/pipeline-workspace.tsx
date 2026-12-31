"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Dialog, Panel, PanelBody, PanelHeader } from "@/components/ui";
import { ApiRequestError, mutateJson, readJson } from "@/lib/client-api";

type TrackType = "career" | "client" | "project";

interface PipelineView {
  id: string;
  workspaceId: string;
  opportunityId: string;
  opportunityTitle: string;
  trackType: TrackType;
  stage: string;
  version: number;
  updatedAt: string;
  createdAt: string;
  deadlineAt: string | null;
}

interface BoardColumn {
  stage: string;
  opportunities: PipelineView[];
}

interface BoardData {
  track: TrackType;
  columns: BoardColumn[];
  stages: string[];
}

interface ActivityView {
  id: string;
  type: string;
  text: string;
  sourceAttribution: string | null;
  deliveryState: string;
  createdAt: string;
}

interface Followup {
  id: string;
  opportunityId: string;
  contactId: string | null;
  contactName: string;
  contactDoNotContact: boolean;
  dueAt: string;
  timezone: string;
  reason: string;
  status: string;
  suppressed: boolean;
}

interface Contact {
  id: string;
  name: string;
  email: string | null;
  doNotContact: boolean;
}

interface DetailData {
  pipeline: PipelineView;
  timeline: ActivityView[];
  followups: Followup[];
  contacts: Contact[];
  suggestion: { dueAt: string; timezone: string; reason: string };
}

const TRACK_LABELS: Record<TrackType, string> = {
  career: "Career",
  client: "Client",
  project: "Project",
};

const STAGE_LABELS: Record<string, string> = {
  discovered: "Discovered",
  shortlisted: "Shortlisted",
  preparing: "Preparing",
  ready_for_review: "Ready for review",
  applied: "Applied",
  interviewing: "Interviewing",
  offer: "Offer",
  accepted: "Accepted",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  potential_fit: "Potential fit",
  researched: "Researched",
  qualified: "Qualified",
  drafting_outreach: "Drafting outreach",
  ready_for_approval: "Ready for approval",
  contacted: "Contacted",
  replied: "Replied",
  discovery_meeting: "Discovery meeting",
  proposal: "Proposal",
  negotiation: "Negotiation",
  won: "Won",
  lost: "Lost",
  nurture: "Nurture",
  bid_preparation: "Bid preparation",
  submitted: "Submitted",
  awarded: "Awarded",
  declined: "Declined",
};

function labelFor(stage: string): string {
  return STAGE_LABELS[stage] ?? stage.replace(/_/g, " ");
}

function requiresConfirmation(stage: string): boolean {
  return stage === "applied" || stage === "contacted" || stage === "submitted";
}

function friendlyError(error: unknown): string {
  if (error instanceof ApiRequestError) return error.message;
  return "The pipeline change could not be completed. Nothing was changed.";
}

function localInputValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function formatWhen(value: string | null): string {
  if (!value) return "No deadline";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function isDueNow(followup: Followup): boolean {
  return (
    followup.status === "open" &&
    !followup.suppressed &&
    !followup.contactDoNotContact &&
    new Date(followup.dueAt).getTime() <= Date.now()
  );
}

function sortByDeadline(items: PipelineView[]): PipelineView[] {
  return [...items].sort((a, b) => {
    const left = a.deadlineAt ? new Date(a.deadlineAt).getTime() : Number.POSITIVE_INFINITY;
    const right = b.deadlineAt ? new Date(b.deadlineAt).getTime() : Number.POSITIVE_INFINITY;
    return left - right;
  });
}

export function PipelineWorkspace() {
  const [track, setTrack] = useState<TrackType>("career");
  const [openOpportunityId, setOpenOpportunityId] = useState("");
  const openedFromLink = useRef(false);
  const [board, setBoard] = useState<BoardData | null>(null);
  const [view, setView] = useState<"board" | "list">("board");
  const [detail, setDetail] = useState<DetailData | null>(null);
  const [moveTarget, setMoveTarget] = useState<{
    item: PipelineView;
    toStage: string;
  } | null>(null);
  const [targetStage, setTargetStage] = useState<Record<string, string>>({});
  const [confirmationTime, setConfirmationTime] = useState("");
  const [confirmationSource, setConfirmationSource] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [followupDue, setFollowupDue] = useState("");
  const [followupContact, setFollowupContact] = useState("");
  const [followupReason, setFollowupReason] = useState("");
  const [activityType, setActivityType] = useState("interaction");
  const [activityText, setActivityText] = useState("");
  const [activitySource, setActivitySource] = useState("");
  const [activityDelivery, setActivityDelivery] = useState("internal");
  const [outcomeType, setOutcomeType] = useState<"confirmed" | "qualified" | "won">("confirmed");
  const [outcomeDetails, setOutcomeDetails] = useState("");
  const [outcomeAmount, setOutcomeAmount] = useState("");
  const [outcomeCurrency, setOutcomeCurrency] = useState("NGN");
  const [rescheduleDates, setRescheduleDates] = useState<Record<string, string>>({});
  const [movedOpportunityId, setMovedOpportunityId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const totalOpportunities = useMemo(
    () => board?.columns.reduce((total, column) => total + column.opportunities.length, 0) ?? 0,
    [board],
  );

  const loadBoard = useCallback(async (selectedTrack: TrackType) => {
    const data = await readJson<BoardData>(`/api/pipelines?track=${selectedTrack}`);
    setBoard(data);
    return data;
  }, []);

  const loadDetail = useCallback(async (opportunityId: string) => {
    const data = await readJson<DetailData>(`/api/opportunities/${opportunityId}/pipeline`);
    setDetail(data);
    setFollowupContact((current) =>
      data.contacts.some((contact) => contact.id === current) ? current : "",
    );
    if (!followupDue) {
      setFollowupDue(localInputValue(data.suggestion.dueAt));
      setFollowupReason(data.suggestion.reason);
    }
    return data;
  }, [followupDue]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const opportunityId = params.get("opportunity");
    const requestedTrack = params.get("track");
    if (opportunityId) setOpenOpportunityId(opportunityId);
    if (requestedTrack === "career" || requestedTrack === "client" || requestedTrack === "project") {
      setTrack(requestedTrack);
    }
  }, []);

  useEffect(() => {
    if (!openOpportunityId || !board || openedFromLink.current) return;
    const exists = board.columns.some((column) =>
      column.opportunities.some((item) => item.opportunityId === openOpportunityId),
    );
    if (!exists) return;
    openedFromLink.current = true;
    void loadDetail(openOpportunityId).catch((caught) => setError(friendlyError(caught)));
  }, [board, openOpportunityId, loadDetail]);

  useEffect(() => {
    let active = true;
    setBusy(true);
    setError("");
    void loadBoard(track)
      .catch((caught) => {
        if (active) setError(friendlyError(caught));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [loadBoard, track]);

  useEffect(() => {
    if (!movedOpportunityId) return;
    const card = document.getElementById(`pipeline-card-${movedOpportunityId}`);
    card?.focus();
    const timer = window.setTimeout(() => setMovedOpportunityId(""), 700);
    return () => window.clearTimeout(timer);
  }, [movedOpportunityId, board]);

  async function addOutcome() {
    if (!detail) return;
    setError("");
    setBusy(true);
    try {
      const parsedAmount = outcomeAmount.trim() === "" ? null : Number(outcomeAmount);
      if (parsedAmount !== null && (!Number.isFinite(parsedAmount) || parsedAmount < 0)) {
        throw new Error("Enter a non-negative amount, or leave it blank.");
      }
      await mutateJson("/api/outcomes", "POST", {
        opportunityId: detail.pipeline.opportunityId,
        outcomeType,
        details: outcomeDetails.trim(),
        amountCents: parsedAmount === null ? null : Math.round(parsedAmount * 100),
        currency: parsedAmount === null ? null : outcomeCurrency.trim().toUpperCase(),
      });
      setOutcomeDetails("");
      setOutcomeAmount("");
      setNotice("Confirmed outcome recorded. Growth and Overview now use it.");
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function refresh(opportunityId?: string) {
    setBusy(true);
    setError("");
    try {
      await loadBoard(track);
      if (opportunityId) await loadDetail(opportunityId);
      else if (detail) await loadDetail(detail.pipeline.opportunityId);
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  function openMove(item: PipelineView, toStage: string) {
    if (!toStage || toStage === item.stage) return;
    setMoveTarget({ item, toStage });
    setConfirmationTime(localInputValue(new Date().toISOString()));
    setConfirmationSource("");
    setNotice("");
  }

  async function confirmMove() {
    if (!moveTarget) return;
    const { item, toStage } = moveTarget;
    setError("");
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        expectedVersion: item.version,
        toStage,
      };
      if (requiresConfirmation(toStage)) {
        if (!confirmationTime || !confirmationSource.trim()) {
          setError("Record when and how this outcome was confirmed before moving the stage.");
          setBusy(false);
          return;
        }
        payload.confirmation = {
          confirmedAt: new Date(confirmationTime).toISOString(),
          source: confirmationSource.trim(),
        };
      }
      await mutateJson(`/api/opportunities/${item.opportunityId}/pipeline`, "PATCH", payload);
      setMoveTarget(null);
      setMovedOpportunityId(item.opportunityId);
      setNotice(
        requiresConfirmation(toStage)
          ? `Moved to ${labelFor(toStage)} with confirmation time and source recorded.`
          : `Moved to ${labelFor(toStage)}.`,
      );
      await refresh(item.opportunityId);
    } catch (caught) {
      setError(friendlyError(caught));
      if (caught instanceof ApiRequestError && caught.code === "PIPELINE_CONFLICT") {
        setMoveTarget(null);
        await refresh(item.opportunityId);
        document.getElementById(`pipeline-card-${item.opportunityId}`)?.focus();
      }
    } finally {
      setBusy(false);
    }
  }

  async function openDetail(item: PipelineView) {
    setError("");
    setNotice("");
    setDetail(null);
    setBusy(true);
    try {
      await loadDetail(item.opportunityId);
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function addContact() {
    if (!detail) return;
    setError("");
    setBusy(true);
    try {
      await mutateJson("/api/contacts", "POST", {
        opportunityId: detail.pipeline.opportunityId,
        name: contactName,
        email: contactEmail || null,
      });
      setContactName("");
      setContactEmail("");
      setNotice("Contact added to this opportunity.");
      await refresh(detail.pipeline.opportunityId);
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function updateContact(contact: Contact, doNotContact: boolean) {
    if (!detail) return;
    setError("");
    setBusy(true);
    try {
      await mutateJson(`/api/contacts/${contact.id}`, "PATCH", { doNotContact });
      setNotice(
        doNotContact
          ? "Contact marked do not contact. Related outreach reminders are suppressed."
          : "Contact is contactable again. Existing suppressed reminders remain suppressed.",
      );
      await refresh(detail.pipeline.opportunityId);
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function addFollowup() {
    if (!detail || !followupDue) return;
    setError("");
    setBusy(true);
    try {
      await mutateJson("/api/followups", "POST", {
        opportunityId: detail.pipeline.opportunityId,
        contactId: followupContact || null,
        dueAt: new Date(followupDue).toISOString(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || detail.suggestion.timezone,
        reason: followupReason,
      });
      setNotice("Follow-up scheduled. Due reminders respect do-not-contact suppression.");
      await refresh(detail.pipeline.opportunityId);
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function updateFollowup(id: string, action: "complete" | "dismiss" | "reschedule") {
    if (!detail) return;
    setError("");
    setBusy(true);
    try {
      const body: Record<string, unknown> = { action };
      if (action === "reschedule") {
        const value = rescheduleDates[id];
        if (!value) {
          setError("Choose a new date and time before rescheduling.");
          setBusy(false);
          return;
        }
        body.dueAt = new Date(value).toISOString();
        body.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || detail.suggestion.timezone;
      }
      await mutateJson(`/api/followups/${id}`, "PATCH", body);
      setNotice(`Follow-up ${action === "reschedule" ? "rescheduled" : `${action}d`}.`);
      await refresh(detail.pipeline.opportunityId);
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function addActivity() {
    if (!detail || !activityText.trim() || !activitySource.trim()) return;
    setError("");
    setBusy(true);
    try {
      await mutateJson("/api/activities", "POST", {
        opportunityId: detail.pipeline.opportunityId,
        type: activityType,
        text: activityText,
        sourceAttribution: activitySource,
        deliveryState: activityDelivery,
      });
      setActivityText("");
      setNotice("Activity recorded with its source and delivery state. No message was sent by this app.");
      await refresh(detail.pipeline.opportunityId);
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  function changeTrack(next: TrackType) {
    setTrack(next);
    setDetail(null);
    setMoveTarget(null);
    setNotice("");
  }

  function card(item: PipelineView) {
    const picked = targetStage[item.opportunityId] ?? "";
    return (
      <article
        key={item.id}
        id={`pipeline-card-${item.opportunityId}`}
        tabIndex={-1}
        className={`fd-pipeline-card${movedOpportunityId === item.opportunityId ? " pipeline-moved" : ""}`}
        aria-label={`${item.opportunityTitle}, ${labelFor(item.stage)}`}
      >
        <div className="fd-pipeline-card-body">
          <div className="fd-pipeline-card-head">
            <strong>{item.opportunityTitle}</strong>
            <span>v{item.version}</span>
          </div>
          <p className="fd-pipeline-deadline">Deadline: {formatWhen(item.deadlineAt)}</p>
          <div className="fd-pipeline-card-controls">
            <label className="field">
              <span className="field-label">Move {item.opportunityTitle} to</span>
              <select
                className="field-input"
                value={picked}
                onChange={(event) => setTargetStage((current) => ({ ...current, [item.opportunityId]: event.target.value }))}
                disabled={busy}
              >
                <option value="">Choose another stage</option>
                {(board?.stages ?? []).filter((stage) => stage !== item.stage).map((stage) => (
                  <option key={stage} value={stage}>{labelFor(stage)}</option>
                ))}
              </select>
            </label>
            <Button
              onClick={() => openMove(item, picked)}
              disabled={busy || !picked}
              aria-label={`Review move for ${item.opportunityTitle}`}
            >
              Review move
            </Button>
            <Button
              variant="ghost"
              onClick={() => void openDetail(item)}
              disabled={busy}
              aria-label={`Open activity and follow-ups for ${item.opportunityTitle}`}
            >
              Details
            </Button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <div className="page-stack fd-pipeline" aria-label="Pipeline workspace">
      <div aria-live="polite">
        {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
        {notice ? <div className="alert alert-success" role="status">{notice}</div> : null}
      </div>

      <section className="fd-card fd-pipeline-toolbar">
        <div className="fd-pipeline-toolbar-top">
          <div>
            <p className="eyebrow">Pipeline desk</p>
            <h2>{TRACK_LABELS[track]} board</h2>
            <p>
              {totalOpportunities} tracked {totalOpportunities === 1 ? "opportunity" : "opportunities"}. Stage moves are
              recorded as workspace activity.
            </p>
          </div>
          <div className="fd-segment" role="group" aria-label="View options">
            <button
              type="button"
              className="fd-segment-button"
              aria-pressed={view === "board"}
              onClick={() => setView("board")}
            >
              Board
            </button>
            <button
              type="button"
              className="fd-segment-button"
              aria-pressed={view === "list"}
              onClick={() => setView("list")}
            >
              List
            </button>
          </div>
        </div>
        <div className="fd-pipeline-toolbar-bottom">
          <div className="fd-pipeline-tracks" role="group" aria-label="Pipeline track">
            {(Object.keys(TRACK_LABELS) as TrackType[]).map((name) => (
              <button
                key={name}
                type="button"
                className="fd-track-chip"
                aria-pressed={track === name}
                onClick={() => changeTrack(name)}
                disabled={busy && !board}
              >
                {TRACK_LABELS[name]}
              </button>
            ))}
          </div>
          <p className="fd-pipeline-hint">
            Confirm outcomes with a real time and source. Forbidden or lossy stage moves are rejected by the server.
          </p>
        </div>
      </section>

      {board && board.columns.every((column) => column.opportunities.length === 0) ? (
        <div className="fd-quiet-state">
          <div>
            <strong>No {TRACK_LABELS[track].toLowerCase()} opportunities are available.</strong>
            <p>Start from the Radar and save an opportunity to open a pipeline record.</p>
          </div>
        </div>
      ) : null}

      {board && view === "board" ? (
        <div
          className="fd-pipeline-board"
          role="region"
          aria-label={`${TRACK_LABELS[track]} pipeline board`}
        >
          {board.columns.map((column) => (
            <section key={column.stage} className="fd-pipeline-column" aria-labelledby={`stage-${column.stage}`}>
              <div className="fd-pipeline-column-head">
                <h2 id={`stage-${column.stage}`}>{labelFor(column.stage)}</h2>
                <span>{column.opportunities.length}</span>
              </div>
              <div className="fd-pipeline-column-body">
                {sortByDeadline(column.opportunities).map((item) => card(item))}
                {column.opportunities.length === 0 ? (
                  <p className="fd-pipeline-column-empty">No opportunities in this stage.</p>
                ) : null}
              </div>
            </section>
          ))}
        </div>
      ) : null}

      {board && view === "list" ? (
        <Panel className="fd-pipeline-list">
          <PanelBody>
            <div className="fd-table-wrap">
              <table className="fd-table fd-pipeline-table">
                <caption className="fd-muted-note">
                  {TRACK_LABELS[track]} pipeline, ordered by stage and nearest deadline
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Opportunity</th>
                    <th scope="col">Stage</th>
                    <th scope="col">Deadline</th>
                    <th scope="col">Move</th>
                  </tr>
                </thead>
                <tbody>
                  {board.columns.flatMap((column) =>
                    sortByDeadline(column.opportunities).map((item) => (
                      <tr key={item.id}>
                        <th scope="row" data-label="Opportunity">{item.opportunityTitle}</th>
                        <td data-label="Stage">{labelFor(item.stage)}</td>
                        <td data-label="Deadline">{formatWhen(item.deadlineAt)}</td>
                        <td data-label="Move">
                          <div className="fd-pipeline-list-actions">
                            <label className="field">
                              <span className="visually-hidden">Move {item.opportunityTitle}</span>
                              <select
                                className="field-input"
                                value={targetStage[item.opportunityId] ?? ""}
                                onChange={(event) => setTargetStage((current) => ({ ...current, [item.opportunityId]: event.target.value }))}
                                aria-label={`Move ${item.opportunityTitle}`}
                              >
                                <option value="">Choose stage</option>
                                {board.stages.filter((stage) => stage !== item.stage).map((stage) => (
                                  <option key={stage} value={stage}>{labelFor(stage)}</option>
                                ))}
                              </select>
                            </label>
                            <Button onClick={() => openMove(item, targetStage[item.opportunityId] ?? "")} disabled={busy || !targetStage[item.opportunityId]}>
                              Review move
                            </Button>
                            <Button variant="ghost" onClick={() => void openDetail(item)} disabled={busy}>
                              Details
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          </PanelBody>
        </Panel>
      ) : null}

      {detail ? (
        <Panel className="fd-pipeline-detail">
          <PanelHeader
            title={`${detail.pipeline.opportunityTitle} — ${labelFor(detail.pipeline.stage)}`}
            description="Confirmed stage changes, interactions, contacts, and follow-ups for this opportunity only."
            action={<Button onClick={() => setDetail(null)}>Close details</Button>}
          />
          <PanelBody className="stack">
            <div className="panel">
              <PanelHeader level={3} title="Contacts and do-not-contact" />
              <PanelBody className="stack">
                <div className="stack-sm">
                  {detail.contacts.map((contact) => (
                    <label key={contact.id} className="row row-between" style={{ alignItems: "flex-start" }}>
                      <span>
                        <strong>{contact.name}</strong> {contact.email ? `· ${contact.email}` : ""}
                      </span>
                      <span className="row">
                        <input
                          type="checkbox"
                          checked={contact.doNotContact}
                          disabled={busy}
                          onChange={(event) => void updateContact(contact, event.target.checked)}
                          aria-label={`Do not contact ${contact.name}`}
                        />
                        Do not contact
                      </span>
                    </label>
                  ))}
                  {detail.contacts.length === 0 ? <p className="small muted">No contacts recorded.</p> : null}
                </div>
                <div className="row" style={{ flexWrap: "wrap" }}>
                  <label className="field">
                    <span className="field-label">New contact name</span>
                    <input className="field-input" value={contactName} onChange={(event) => setContactName(event.target.value)} />
                  </label>
                  <label className="field">
                    <span className="field-label">Email (optional)</span>
                    <input type="email" className="field-input" value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} />
                  </label>
                  <Button onClick={() => void addContact()} disabled={busy || !contactName.trim()}>Add contact</Button>
                </div>
              </PanelBody>
            </div>

            <div className="panel">
              <PanelHeader
                level={3}
                title="Follow-ups"
                description={`${detail.suggestion.reason} Suggested ${formatWhen(detail.suggestion.dueAt)} in ${detail.suggestion.timezone}.`}
              />
              <PanelBody className="stack">
                <div className="row" style={{ flexWrap: "wrap" }}>
                  <label className="field">
                    <span className="field-label">Follow-up date in your local time</span>
                    <input
                      type="datetime-local"
                      className="field-input"
                      value={followupDue}
                      onChange={(event) => setFollowupDue(event.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Contact (optional)</span>
                    <select className="field-input" value={followupContact} onChange={(event) => setFollowupContact(event.target.value)}>
                      <option value="">General reminder</option>
                      {detail.contacts.map((contact) => (
                        <option key={contact.id} value={contact.id}>{contact.name}{contact.doNotContact ? " (do not contact)" : ""}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field" style={{ flex: "1 1 14rem" }}>
                    <span className="field-label">Reason</span>
                    <input className="field-input" value={followupReason} onChange={(event) => setFollowupReason(event.target.value)} />
                  </label>
                  <Button variant="primary" onClick={() => void addFollowup()} disabled={busy || !followupDue}>Schedule follow-up</Button>
                </div>
                <p className="field-hint">
                  The server stores UTC and the original IANA time zone, and rechecks do-not-contact suppression before
                  showing a reminder due.
                </p>
                <div className="stack-sm">
                  {detail.followups.map((followup) => (
                    <div key={followup.id} className="panel">
                      <PanelBody className="stack-sm">
                        <div className="row row-between">
                          <strong>{followup.contactName}</strong>
                          <span className="small muted">
                            {isDueNow(followup) ? "Due now · " : ""}
                            {followup.status}{followup.suppressed ? " · suppressed" : ""}
                          </span>
                        </div>
                        <p>{followup.reason}</p>
                        <p className="small muted">Due {formatWhen(followup.dueAt)} · originally saved in {followup.timezone}</p>
                        {followup.status === "open" && !followup.suppressed ? (
                          <div className="row" style={{ flexWrap: "wrap" }}>
                            <label className="field">
                              <span className="field-label">Reschedule {followup.contactName}</span>
                              <input
                                type="datetime-local"
                                className="field-input"
                                value={rescheduleDates[followup.id] ?? localInputValue(followup.dueAt)}
                                onChange={(event) => setRescheduleDates((current) => ({ ...current, [followup.id]: event.target.value }))}
                              />
                            </label>
                            <Button onClick={() => void updateFollowup(followup.id, "reschedule")} disabled={busy}>Reschedule</Button>
                            <Button onClick={() => void updateFollowup(followup.id, "complete")} disabled={busy}>Complete</Button>
                            <Button variant="ghost" onClick={() => void updateFollowup(followup.id, "dismiss")} disabled={busy}>Dismiss</Button>
                          </div>
                        ) : null}
                      </PanelBody>
                    </div>
                  ))}
                  {detail.followups.length === 0 ? <p className="small muted">No follow-ups scheduled.</p> : null}
                </div>
              </PanelBody>
            </div>

            <div className="panel">
              <PanelHeader
                level={3}
                title="Confirmed outcome"
                description="Record what happened outside this app. Generated documents, uploads, and draft events are never counted as wins."
              />
              <PanelBody className="stack">
                <div className="row" style={{ flexWrap: "wrap" }}>
                  <label className="field">
                    <span className="field-label">Outcome</span>
                    <select
                      className="field-input"
                      value={outcomeType}
                      onChange={(event) => setOutcomeType(event.target.value as "confirmed" | "qualified" | "won")}
                    >
                      <option value="confirmed">Confirmed external action</option>
                      <option value="qualified">Qualified opportunity</option>
                      <option value="won">Won</option>
                    </select>
                  </label>
                  <label className="field">
                    <span className="field-label">Income amount (optional)</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      className="field-input"
                      value={outcomeAmount}
                      onChange={(event) => setOutcomeAmount(event.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Currency</span>
                    <input
                      className="field-input"
                      maxLength={3}
                      value={outcomeCurrency}
                      onChange={(event) => setOutcomeCurrency(event.target.value.toUpperCase())}
                      disabled={outcomeAmount.trim() === ""}
                    />
                  </label>
                  <label className="field" style={{ flex: "1 1 16rem" }}>
                    <span className="field-label">Confirmation note</span>
                    <input
                      className="field-input"
                      value={outcomeDetails}
                      onChange={(event) => setOutcomeDetails(event.target.value)}
                      placeholder="e.g. signed statement of work"
                    />
                  </label>
                  <Button onClick={() => void addOutcome()} disabled={busy}>Record outcome</Button>
                </div>
              </PanelBody>
            </div>

            <div className="panel">
              <PanelHeader level={3} title="Activity" description="Record what happened with an explicit source. Delivery states are recorded evidence, not a claim that this app sent something." />
              <PanelBody className="stack">
                <div className="row" style={{ flexWrap: "wrap" }}>
                  <label className="field">
                    <span className="field-label">Activity type</span>
                    <input className="field-input" value={activityType} onChange={(event) => setActivityType(event.target.value)} />
                  </label>
                  <label className="field">
                    <span className="field-label">Delivery state</span>
                    <select className="field-input" value={activityDelivery} onChange={(event) => setActivityDelivery(event.target.value)}>
                      <option value="internal">Internal record</option>
                      <option value="draft">Draft prepared</option>
                      <option value="sent">Sent outside this app</option>
                      <option value="delivered">Delivered, confirmed</option>
                    </select>
                  </label>
                  <label className="field" style={{ flex: "1 1 12rem" }}>
                    <span className="field-label">Source of this activity</span>
                    <input className="field-input" value={activitySource} onChange={(event) => setActivitySource(event.target.value)} placeholder="e.g. email reply from recruiter" />
                  </label>
                  <label className="field" style={{ flex: "1 1 16rem" }}>
                    <span className="field-label">What happened</span>
                    <input className="field-input" value={activityText} onChange={(event) => setActivityText(event.target.value)} />
                  </label>
                  <Button onClick={() => void addActivity()} disabled={busy || !activityText.trim() || !activitySource.trim()}>Record activity</Button>
                </div>
                <ol className="stack-sm" style={{ listStyle: "none", padding: 0 }}>
                  {detail.timeline.map((activity) => (
                    <li key={activity.id} className="panel">
                      <PanelBody className="stack-sm">
                        <div className="row row-between">
                          <strong>{activity.type.replace(/_/g, " ")}</strong>
                          <span className="small muted">{formatWhen(activity.createdAt)}</span>
                        </div>
                        <p>{activity.text}</p>
                        <p className="small muted">Delivery: {activity.deliveryState} · source: {activity.sourceAttribution ?? "not supplied"}</p>
                      </PanelBody>
                    </li>
                  ))}
                </ol>
                {detail.timeline.length === 0 ? <p className="small muted">No activity recorded yet.</p> : null}
              </PanelBody>
            </div>
          </PanelBody>
        </Panel>
      ) : null}

      <Dialog
        open={moveTarget !== null}
        title={moveTarget ? `Move ${moveTarget.item.opportunityTitle}` : "Move opportunity"}
        onClose={() => setMoveTarget(null)}
      >
        {moveTarget ? (
          <div className="stack">
            <p>
              Move from <strong>{labelFor(moveTarget.item.stage)}</strong> to{" "}
              <strong>{labelFor(moveTarget.toStage)}</strong>?
            </p>
            {requiresConfirmation(moveTarget.toStage) ? (
              <div className="stack">
                <p className="field-hint">
                  This stage asserts that something happened outside this app. Record the actual confirmation time and
                  source. A vague button click is not accepted as proof.
                </p>
                <label className="field">
                  <span className="field-label">Confirmed at</span>
                  <input
                    type="datetime-local"
                    className="field-input"
                    value={confirmationTime}
                    onChange={(event) => setConfirmationTime(event.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Confirmation source</span>
                  <input
                    className="field-input"
                    value={confirmationSource}
                    onChange={(event) => setConfirmationSource(event.target.value)}
                    placeholder="e.g. confirmation email from hiring manager"
                  />
                </label>
              </div>
            ) : (
              <p className="field-hint">This move is recorded as an internal planning change, not a confirmed outcome.</p>
            )}
            <div className="row">
              <Button variant="primary" onClick={() => void confirmMove()} disabled={busy}>Confirm stage move</Button>
              <Button onClick={() => setMoveTarget(null)} disabled={busy}>Cancel</Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
