"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Panel, PanelBody, PanelHeader, StatusBadge } from "@/components/ui";
import { NotificationEmailControls } from "@/components/notifications/notification-email-controls";
import { ApiRequestError, mutateJson } from "@/lib/client-api";
import { FactReview } from "./fact-review";
import { TrackCards } from "./track-cards";
import {
  emptyTrackForm,
  trackFormFieldErrors,
  trackFormFromRecord,
  trackFormToPreferences,
  type OnboardingState,
  type ProfileFact,
  type ProfileResponse,
  type TrackForm,
  type TrackRecord,
  type TrackType,
} from "./types";

const STEP_COPY = [
  { title: "Describe your work", detail: "Start from what you actually do. You decide whether a model can help, and nothing is sent without your permission." },
  { title: "Review every fact", detail: "Only confirmed facts can support matching. Edit or reject anything that is not accurate." },
  { title: "Choose your tracks", detail: "Career, client acquisition and projects each keep their own preferences. Save a track to activate it." },
  { title: "Review and finish", detail: "Check what is saved. Optional connections stay visible and off until they are verified." },
];
const STEP_LABELS = ["Describe", "Review facts", "Choose tracks", "Finish"];
const TRACK_TYPES: TrackType[] = ["career", "client", "project"];
const TRACK_LABELS: Record<TrackType, string> = {
  career: "Career",
  client: "Client Acquisition",
  project: "Projects",
};

type Notice = { kind: "success" | "error" | "info"; text: string } | null;

function formsFromTracks(tracks: TrackRecord[]): Record<TrackType, TrackForm> {
  return {
    career: trackFormFromRecord(tracks.find((track) => track.type === "career")),
    client: trackFormFromRecord(tracks.find((track) => track.type === "client")),
    project: trackFormFromRecord(tracks.find((track) => track.type === "project")),
  };
}

function mergeStep(steps: number[], step: number): number[] {
  return Array.from(new Set([...steps, step])).sort((a, b) => a - b);
}

export function OnboardingWizard() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [step, setStep] = useState(1);
  const [completedSteps, setCompletedSteps] = useState<number[]>([]);
  const [facts, setFacts] = useState<ProfileFact[]>([]);
  const [tracks, setTracks] = useState<TrackRecord[]>([]);
  const [forms, setForms] = useState<Record<TrackType, TrackForm>>(() => ({
    career: emptyTrackForm(),
    client: emptyTrackForm(),
    project: emptyTrackForm(),
  }));
  const [description, setDescription] = useState("");
  const [consent, setConsent] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [saveStatus, setSaveStatus] = useState("");
  const [proposalPending, setProposalPending] = useState(false);
  const [factPendingId, setFactPendingId] = useState<string | null>(null);
  const [trackPending, setTrackPending] = useState<TrackType | null>(null);
  const [trackMessages, setTrackMessages] = useState<Partial<Record<TrackType, string>>>({});
  const [trackFieldErrors, setTrackFieldErrors] = useState<
    Partial<Record<TrackType, Partial<Record<keyof TrackForm, string>>>>
  >({});
  const [manualType, setManualType] = useState("skill");
  const [manualKey, setManualKey] = useState("");
  const [manualValue, setManualValue] = useState("");
  const [manualPending, setManualPending] = useState(false);
  const [finishPending, setFinishPending] = useState(false);
  const [finished, setFinished] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const loadedRef = useRef(false);

  const confirmedFacts = useMemo(() => facts.filter((fact) => fact.status === "confirmed"), [facts]);
  const activeTracks = useMemo(() => tracks.filter((track) => track.active), [tracks]);
  const activeByType = useMemo(
    () => ({
      career: tracks.some((track) => track.type === "career" && track.active),
      client: tracks.some((track) => track.type === "client" && track.active),
      project: tracks.some((track) => track.type === "project" && track.active),
    }),
    [tracks],
  );

  const loadWorkspace = useCallback(async () => {
    const [profileResponse, stateResponse] = await Promise.all([
      fetch("/api/profile", { cache: "no-store" }),
      fetch("/api/onboarding", { cache: "no-store" }),
    ]);
    if (!profileResponse.ok) throw new Error("Your saved profile could not be loaded.");
    if (!stateResponse.ok) throw new Error("Your saved onboarding progress could not be loaded.");
    const profile = (await profileResponse.json()) as ProfileResponse;
    const statePayload = (await stateResponse.json()) as { state: OnboardingState };
    return { profile, state: statePayload.state };
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { profile, state } = await loadWorkspace();
        if (!active) return;
        setFacts(profile.facts);
        setTracks(profile.tracks);
        setForms(formsFromTracks(profile.tracks));
        setStep(Math.min(4, Math.max(1, state.currentStep)));
        setCompletedSteps(state.completedSteps);
        const savedDescription = state.draft.description;
        setDescription(typeof savedDescription === "string" ? savedDescription : "");
        setConsent(state.draft.descriptionConsent === true);
        setLoadError("");
        loadedRef.current = true;
      } catch (error) {
        if (!active) return;
        setLoadError(error instanceof Error ? error.message : "The workspace could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadWorkspace]);

  useEffect(() => {
    if (loading || loadError || finished || !loadedRef.current) return;
    const timer = window.setTimeout(async () => {
      try {
        await mutateJson("/api/onboarding", "PUT", {
          draft: {
            description: consent ? description : "",
            descriptionConsent: consent,
          },
        });
        setSaveStatus(consent ? "Draft saved" : "Model processing off");
      } catch (error) {
        setSaveStatus(
          error instanceof ApiRequestError ? `Draft not saved: ${error.message}` : "Draft not saved",
        );
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [description, consent, loading, loadError, finished]);

  useEffect(() => {
    if (!loading && !loadError) {
      const timer = window.setTimeout(() => headingRef.current?.focus(), 30);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [step, loading, loadError]);

  async function saveProgress(nextStep: number, nextCompleted: number[]) {
    setTransitioning(true);
    setNotice(null);
    try {
      await mutateJson("/api/onboarding", "PUT", {
        currentStep: nextStep,
        completedSteps: nextCompleted,
        draft: {
          description: consent ? description : "",
          descriptionConsent: consent,
        },
      });
      setCompletedSteps(nextCompleted);
      setStep(nextStep);
    } catch (error) {
      setNotice({
        kind: "error",
        text: error instanceof ApiRequestError ? error.message : "Your progress could not be saved. Try again.",
      });
    } finally {
      setTransitioning(false);
    }
  }

  async function continueFrom(stepNumber: number) {
    if (stepNumber === 1 && confirmedFacts.length === 0) {
      setNotice({
        kind: "info",
        text: "Confirm at least one fact before continuing. You can add one manually below.",
      });
      return;
    }
    if (stepNumber === 3 && activeTracks.length === 0) {
      setNotice({
        kind: "info",
        text: "Save at least one active track before continuing.",
      });
      return;
    }
    await saveProgress(Math.min(4, stepNumber + 1), mergeStep(completedSteps, stepNumber));
  }

  async function proposeFacts() {
    if (proposalPending) return;
    setNotice(null);
    if (description.trim().length < 10) {
      setNotice({ kind: "info", text: "Add a little more detail so there is something to review." });
      return;
    }
    if (!consent) {
      setNotice({ kind: "info", text: "Model proposals are off. Add facts manually below." });
      return;
    }
    setProposalPending(true);
    try {
      const result = await mutateJson<{ facts: ProfileFact[]; message: string }>(
        "/api/profile/proposals",
        "POST",
        { description: description.trim(), consent },
      );
      const refreshed = await loadWorkspace();
      setFacts(refreshed.profile.facts);
      if (result.facts.length > 0) {
        setNotice({ kind: "success", text: result.message });
        await saveProgress(2, mergeStep(completedSteps, 1));
      } else {
        setNotice({ kind: "info", text: result.message });
      }
    } catch (error) {
      setNotice({
        kind: "error",
        text:
          error instanceof ApiRequestError
            ? error.message
            : "Profile proposals could not be created. Add facts manually.",
      });
    } finally {
      setProposalPending(false);
    }
  }

  async function addManualFact() {
    if (manualPending) return;
    setNotice(null);
    if (!manualKey.trim() || !manualValue.trim()) {
      setNotice({ kind: "info", text: "Add a label and value for the manual fact." });
      return;
    }
    setManualPending(true);
    try {
      const result = await mutateJson<{ fact: ProfileFact }>("/api/profile/facts", "POST", {
        type: manualType,
        key: manualKey.trim(),
        value: manualValue.trim(),
      });
      setFacts((current) => [result.fact, ...current]);
      setManualKey("");
      setManualValue("");
      setNotice({ kind: "success", text: "Fact added. Review it before finishing." });
    } catch (error) {
      setNotice({
        kind: "error",
        text: error instanceof ApiRequestError ? error.message : "The fact could not be added.",
      });
    } finally {
      setManualPending(false);
    }
  }

  async function decideFact(id: string, decision: "confirm" | "edit" | "reject", value?: unknown) {
    if (factPendingId) return;
    setFactPendingId(id);
    setNotice(null);
    try {
      const result = await mutateJson<{ fact: ProfileFact }>(
        `/api/profile/facts/${encodeURIComponent(id)}/decision`,
        "POST",
        { decision, ...(value !== undefined ? { value } : {}) },
      );
      setFacts((current) => current.map((fact) => (fact.id === id ? result.fact : fact)));
      setNotice({
        kind: decision === "reject" ? "info" : "success",
        text:
          decision === "confirm"
            ? "Fact confirmed. It can now support matching."
            : decision === "edit"
              ? "Edited fact confirmed. The previous value is no longer used."
              : "Fact rejected and excluded from matching.",
      });
    } catch (error) {
      setNotice({
        kind: "error",
        text:
          error instanceof ApiRequestError
            ? error.message
            : "The fact could not be updated. Its previous state is still saved.",
      });
    } finally {
      setFactPendingId(null);
    }
  }

  async function saveTrack(type: TrackType) {
    if (trackPending) return;
    const errors = trackFormFieldErrors(type, forms[type]);
    setTrackFieldErrors((current) => ({ ...current, [type]: errors }));
    if (Object.keys(errors).length > 0) {
      setTrackMessages((current) => ({ ...current, [type]: "Not saved: fix the highlighted fields." }));
      setNotice({ kind: "error", text: "Check the highlighted track fields and save again." });
      return;
    }
    setTrackPending(type);
    setNotice(null);
    setTrackMessages((current) => ({ ...current, [type]: "Saving…" }));
    try {
      const existing = tracks.find((track) => track.type === type);
      const result = await mutateJson<{ track: TrackRecord }>(
        `/api/tracks/${type}`,
        "PUT",
        {
          active: forms[type].active,
          activationConfirmed: forms[type].active,
          preferences: trackFormToPreferences(type, forms[type]),
          scoringWeights: existing?.scoringWeights ?? {},
        },
      );
      setTracks((current) => [
        ...current.filter((track) => track.type !== type),
        result.track,
      ]);
      setTrackMessages((current) => ({
        ...current,
        [type]: result.track.active
          ? `${TRACK_LABELS[type]} is active and saved.`
          : `${TRACK_LABELS[type]} is paused with its settings kept.`,
      }));
    } catch (error) {
      const message =
        error instanceof ApiRequestError ? error.message : "The track could not be saved.";
      setTrackMessages((current) => ({ ...current, [type]: `Not saved: ${message}` }));
      setNotice({ kind: "error", text: message });
    } finally {
      setTrackPending(null);
    }
  }

  async function finish() {
    if (finishPending) return;
    setFinishPending(true);
    setNotice(null);
    try {
      await mutateJson("/api/onboarding", "POST", {});
      setCompletedSteps((current) => mergeStep(current, 4));
      setFinished(true);
      setNotice({ kind: "success", text: "Setup complete. Your profile and active tracks are saved." });
      setSaveStatus("Setup complete");
    } catch (error) {
      setNotice({
        kind: "error",
        text: error instanceof ApiRequestError ? error.message : "Setup could not be completed. Try again.",
      });
    } finally {
      setFinishPending(false);
    }
  }

  if (loading) {
    return (
      <div className="onboarding-card" role="status" aria-live="polite">
        <p className="eyebrow">Loading workspace</p>
        <div className="skeleton" />
        <div className="skeleton skeleton-short" />
        <p className="small muted">Checking your saved profile and onboarding progress…</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="onboarding-card" role="alert">
        <h2>We could not open onboarding</h2>
        <p>{loadError}</p>
        <Button variant="primary" onClick={() => window.location.reload()}>
          Try again
        </Button>
      </div>
    );
  }

  const finishComplete = completedSteps.includes(4);
  const descriptionTooShort =
    consent && description.trim().length > 0 && description.trim().length < 10;

  return (
    <div className="onboarding-shell fd-profile-wizard">
      <aside className="onboarding-aside">
        <p className="eyebrow">Profile confidence</p>
        <h2>Evidence first, then opportunity.</h2>
        <p className="muted">
          Only confirmed facts support matching. Model processing stays off until you allow it, and manual entry remains
          available either way.
        </p>
        <div className="stack-sm">
          <StatusBadge tone={consent ? "cyan" : "neutral"}>
            Model processing {consent ? "allowed" : "off"}
          </StatusBadge>
          <StatusBadge tone={confirmedFacts.length > 0 ? "cyan" : "amber"}>
            {confirmedFacts.length} confirmed fact{confirmedFacts.length === 1 ? "" : "s"}
          </StatusBadge>
          <StatusBadge tone={activeTracks.length > 0 ? "cyan" : "amber"}>
            {activeTracks.length} active track{activeTracks.length === 1 ? "" : "s"}
          </StatusBadge>
        </div>
      </aside>

      <div className="onboarding-card">
        <div className="row-between">
          <p className="eyebrow">
            Step {step} of 4 · {STEP_LABELS[step - 1]}
          </p>
          <p className="small muted" role="status">
            {finished ? "Setup complete" : completedSteps.length === 4 ? "All steps complete" : saveStatus}
          </p>
        </div>

        <ol className="stepper" aria-label="Onboarding progress">
          {STEP_LABELS.map((label, index) => {
            const number = index + 1;
            const complete = completedSteps.includes(number);
            return (
              <li
                key={label}
                data-state={number === step ? "current" : complete ? "complete" : "upcoming"}
                aria-current={number === step ? "step" : undefined}
              >
                <span className="stepper-dot">{complete ? "✓" : number}</span>
                <span>{label}</span>
              </li>
            );
          })}
        </ol>

        {notice ? (
          <div
            className={`notice notice-${notice.kind}`}
            role={notice.kind === "error" ? "alert" : "status"}
          >
            {notice.text}
          </div>
        ) : null}

        <section className="wizard-step" key={step} aria-labelledby="step-heading">
          <h2 id="step-heading" ref={headingRef} tabIndex={-1}>
            {STEP_COPY[step - 1].title}
          </h2>
          <p className="muted">{STEP_COPY[step - 1].detail}</p>

          {step === 1 ? (
            <>
              <div className="field">
                <label className="field-label" htmlFor="description">
                  Professional description
                </label>
                <textarea
                  id="description"
                  className="field-input field-textarea"
                  rows={6}
                  maxLength={8000}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="What you do, who you help, the outcomes you create and what you want next. Avoid contact details and secrets."
                  aria-invalid={descriptionTooShort ? true : undefined}
                  aria-describedby={descriptionTooShort ? "description-hint description-error" : "description-hint"}
                />
                <p id="description-hint" className="field-hint">
                  This draft is saved in your workspace when model processing is allowed. Included
                  facts will be proposed for review; none are confirmed automatically.
                </p>
                {descriptionTooShort ? (
                  <p id="description-error" className="field-error">
                    Add at least 10 characters before asking the model for proposals.
                  </p>
                ) : null}
              </div>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(event) => setConsent(event.target.checked)}
                />
                <span>
                  Allow my description to be processed by the configured free-eligible model to
                  propose profile facts. Email addresses, links and phone-like numbers are removed
                  before sending. See the{" "}
                  <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noreferrer">
                    Gemini API data-processing terms
                  </a>
                  .
                </span>
              </label>

              <div className="row">
                <Button
                  variant="primary"
                  onClick={proposeFacts}
                  disabled={proposalPending || !consent || description.trim().length < 10}
                >
                  {proposalPending ? "Proposing facts…" : "Propose facts for review"}
                </Button>
                <span className="small muted">
                  {consent
                    ? "Model output is validated and retried once before it reaches your review."
                    : "Without consent, add facts manually below."}
                </span>
              </div>

              <Panel>
                <PanelHeader
                  title="Add a fact manually"
                  description="Use this any time, including when model extraction is unavailable."
                />
                <PanelBody>
                  <div className="form-grid">
                    <div className="field">
                      <label className="field-label" htmlFor="manual-type">
                        Fact type
                      </label>
                      <select
                        id="manual-type"
                        className="field-input"
                        value={manualType}
                        onChange={(event) => setManualType(event.target.value)}
                      >
                        <option value="summary">Summary</option>
                        <option value="skill">Skill</option>
                        <option value="service">Service</option>
                        <option value="goal">Goal</option>
                        <option value="experience">Experience</option>
                        <option value="education">Education</option>
                        <option value="rate">Rate</option>
                        <option value="availability">Availability</option>
                      </select>
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor="manual-key">
                        Fact label
                      </label>
                      <input
                        id="manual-key"
                        className="field-input"
                        maxLength={80}
                        value={manualKey}
                        onChange={(event) => setManualKey(event.target.value)}
                        placeholder="e.g. Primary focus"
                      />
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor="manual-value">
                        Fact value
                      </label>
                      <input
                        id="manual-value"
                        className="field-input"
                        maxLength={1000}
                        value={manualValue}
                        onChange={(event) => setManualValue(event.target.value)}
                        placeholder="What is true?"
                      />
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    onClick={addManualFact}
                    disabled={manualPending || !manualKey.trim() || !manualValue.trim()}
                  >
                    {manualPending ? "Adding…" : "Add fact"}
                  </Button>
                </PanelBody>
              </Panel>
            </>
          ) : null}

          {step === 2 ? (
            <FactReview facts={facts} pendingId={factPendingId} onDecision={decideFact} />
          ) : null}

          {step === 3 ? (
            <TrackCards
              forms={forms}
              activeByType={activeByType}
              pendingType={trackPending}
              savedMessage={trackMessages}
              fieldErrors={trackFieldErrors}
              onFormChange={(type, form) => {
                setForms((current) => ({ ...current, [type]: form }));
                setTrackFieldErrors((current) => ({ ...current, [type]: {} }));
                setTrackMessages((current) => {
                  const next = { ...current };
                  delete next[type];
                  return next;
                });
              }}
              onSave={(type) => void saveTrack(type)}
            />
          ) : null}

          {step === 4 ? (
            <div className="stack">
              <div className="summary-grid">
                <Panel>
                  <PanelHeader title="Confirmed facts" description="Only these support matching." />
                  <PanelBody>
                    <p className="summary-number">{confirmedFacts.length}</p>
                    <p className="small muted">
                      {confirmedFacts.map((fact) => fact.key).join(", ") ||
                        "None yet — go back and confirm a fact."}
                    </p>
                  </PanelBody>
                </Panel>
                <Panel>
                  <PanelHeader title="Active tracks" description="You can pause any track later." />
                  <PanelBody>
                    <p className="summary-number">{activeTracks.length}</p>
                    <p className="small muted">
                      {activeTracks.map((track) => TRACK_LABELS[track.type]).join(", ") ||
                        "None yet — go back and save a track."}
                    </p>
                  </PanelBody>
                </Panel>
              </div>

              <Panel>
                <PanelHeader
                  title="Optional connections"
                  description="Email is optional. Other connections are not required for setup and stay off until verified."
                />
                <PanelBody>
                  <div className="stack">
                    <NotificationEmailControls />
                    <ul className="check-list">
                      <li>
                        <span>Box evidence library</span>
                        <StatusBadge tone="neutral">Setup pending</StatusBadge>
                      </li>
                      <li>
                        <span>Discovery connectors</span>
                        <StatusBadge tone="neutral">Setup pending</StatusBadge>
                      </li>
                    </ul>
                  </div>
                </PanelBody>
              </Panel>

              {finished || finishComplete ? (
                <div className="notice notice-success" role="status">
                  Your onboarding is complete. The overview now reflects the facts and tracks you saved.{" "}
                  <Link href="/workspace/overview">Open the workspace overview</Link>
                </div>
              ) : (
                <Button variant="primary" onClick={finish} disabled={finishPending}>
                  {finishPending ? "Finishing…" : "Finish setup"}
                </Button>
              )}
            </div>
          ) : null}
        </section>

        <div className="wizard-actions">
          {step > 1 ? (
            <Button
              variant="ghost"
              onClick={() => void transitionToPrevious()}
              disabled={transitioning}
            >
              Back
            </Button>
          ) : (
            <span />
          )}
          {step < 4 ? (
            <Button
              variant="primary"
              onClick={() => void continueFrom(step)}
              disabled={transitioning || (step === 1 && confirmedFacts.length === 0)}
            >
              {transitioning ? "Saving…" : "Save and continue"}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );

  async function transitionToPrevious() {
    await saveProgress(Math.max(1, step - 1), completedSteps);
  }
}
