"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { StagingProfileDto, StagingProfileFactDto } from "@/modules/profile/postgres";
import type { StagingTrackDto } from "@/modules/tracks/postgres";
import type { StagingOnboardingState } from "@/modules/onboarding/postgres";
import { Button, Panel, PanelBody, PanelHeader } from "@/components/ui";

const ONBOARDING_TOTAL_STEPS = 4;
const ONBOARDING_LABELS = ["Describe", "Review facts", "Choose tracks", "Finish"];
const EDITABLE_TRACK_TYPES = ["career", "client", "project"] as const;
type EditableTrackType = (typeof EDITABLE_TRACK_TYPES)[number];

type ProfileFormState = {
  displayName: string;
  headline: string;
  location: string;
  timezone: string;
  summary: string;
  aiProcessingConsent: boolean;
};

type WorkbenchProps = {
  initialProfile: StagingProfileDto;
  initialFacts: StagingProfileFactDto[];
  initialTracks: StagingTrackDto[];
  initialOnboarding: StagingOnboardingState;
};

type TrackSaveInput = {
  type: EditableTrackType;
  active: boolean;
  activationConfirmed: boolean;
  preferences: Record<string, unknown>;
};

function profileFormFromDto(profile: StagingProfileDto): ProfileFormState {
  return {
    displayName: profile.displayName ?? "",
    headline: profile.headline ?? "",
    location: profile.location ?? "",
    timezone: profile.timezone,
    summary: profile.summary ?? "",
    aiProcessingConsent: profile.aiProcessingConsent,
  };
}

function factText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

function trackLabel(type: string): string {
  return type.charAt(0).toUpperCase() + type.slice(1);
}

function TrackEditor({
  type,
  track,
  busy,
  onSave,
  onError,
}: {
  type: EditableTrackType;
  track: StagingTrackDto | null;
  busy: boolean;
  onSave: (input: TrackSaveInput) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [active, setActive] = useState(track?.active ?? false);
  const [activationConfirmed, setConfirmation] = useState(false);
  const [preferences, setPreferences] = useState(
    JSON.stringify(track?.preferences ?? {}, null, 2),
  );

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    let parsed: unknown;
    try {
      parsed = JSON.parse(preferences || "{}");
    } catch {
      onError("Preferences must be valid JSON.");
      return;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      onError("Preferences must be a JSON object.");
      return;
    }
    await onSave({
      type,
      active,
      activationConfirmed,
      preferences: parsed as Record<string, unknown>,
    });
  }

  return (
    <form
      className="panel"
      style={{ margin: 0 }}
      onSubmit={handleSave}
      aria-label={`${trackLabel(type)} track settings`}
    >
      <div className="panel-body stack-sm">
        <h3 style={{ margin: 0 }}>{trackLabel(type)} track</h3>
        <p className="small muted" style={{ margin: 0 }}>
          {track?.active ? "Currently active." : "Currently inactive."} Saving preferences
          keeps imported scoring weights and discovery strategy.
        </p>
        <label style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <input
            type="checkbox"
            checked={active}
            onChange={(event) => setActive(event.target.checked)}
          />
          Active
        </label>
        {active ? (
          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <input
              type="checkbox"
              checked={activationConfirmed}
              onChange={(event) => setConfirmation(event.target.checked)}
            />
            I confirm that this track should be active
          </label>
        ) : null}
        <div className="field">
          <label className="field-label" htmlFor={`stage-track-preferences-${type}`}>
            Preferences (JSON)
          </label>
          <textarea
            id={`stage-track-preferences-${type}`}
            className="field-input field-textarea"
            rows={6}
            value={preferences}
            onChange={(event) => setPreferences(event.target.value)}
            spellCheck={false}
          />
        </div>
        <div className="row">
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? "Saving…" : `Save ${type} track`}
          </Button>
        </div>
      </div>
    </form>
  );
}

export function ProfileWorkbench({
  initialProfile,
  initialFacts,
  initialTracks,
  initialOnboarding,
}: WorkbenchProps) {
  const router = useRouter();
  const [profile, setProfile] = useState(initialProfile);
  const [profileForm, setProfileForm] = useState(profileFormFromDto(initialProfile));
  const [facts, setFacts] = useState(initialFacts);
  const [tracks, setTracks] = useState(initialTracks);
  const [onboarding, setOnboarding] = useState(initialOnboarding);
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [newFactType, setNewFactType] = useState("skill");
  const [newFactKey, setNewFactKey] = useState("");
  const [newFactValue, setNewFactValue] = useState("");
  const [editingFactId, setEditingFactId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  async function request<T>(path: string, method: string, payload?: unknown): Promise<T> {
    const csrfResponse = await fetch("/api/stage/auth/csrf", { cache: "no-store" });
    if (!csrfResponse.ok) throw new Error("Unable to prepare this change. Reload and try again.");
    const csrfData = (await csrfResponse.json()) as { csrfToken?: unknown };
    if (typeof csrfData.csrfToken !== "string") {
      throw new Error("Unable to prepare this change. Reload and try again.");
    }
    const response = await fetch(path, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfData.csrfToken,
      },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (response.status === 401) {
      router.replace("/stage/login");
      throw new Error("Your session expired. Sign in again.");
    }
    const data = (await response.json().catch(() => null)) as
      | (T & { error?: unknown })
      | null;
    if (!response.ok) {
      throw new Error(
        typeof data?.error === "string" ? data.error : "The change could not be saved.",
      );
    }
    return data as T;
  }

  async function act(action: string, success: string, work: () => Promise<void>) {
    if (pending) return;
    setPending(action);
    setError("");
    setMessage("");
    try {
      await work();
      setMessage(success);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The change could not be saved.");
    } finally {
      setPending(null);
    }
  }

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    if (!profileForm.timezone.trim()) {
      setError("Enter a timezone before saving the profile.");
      return;
    }
    await act("profile", "Profile saved.", async () => {
      const data = await request<{
        profile: StagingProfileDto;
        facts: StagingProfileFactDto[];
        tracks: StagingTrackDto[];
      }>("/api/stage/profile", "PATCH", {
        displayName: profileForm.displayName.trim() || null,
        headline: profileForm.headline.trim() || null,
        location: profileForm.location.trim() || null,
        timezone: profileForm.timezone.trim(),
        summary: profileForm.summary.trim() || null,
        aiProcessingConsent: profileForm.aiProcessingConsent,
        expectedVersion: profile.updatedAt,
      });
      setProfile(data.profile);
      setProfileForm(profileFormFromDto(data.profile));
      setFacts(data.facts);
      setTracks(data.tracks);
    });
  }

  async function addManualFact(event: React.FormEvent) {
    event.preventDefault();
    if (!newFactKey.trim() || !newFactValue.trim()) {
      setError("Add a label and value for the manual fact.");
      return;
    }
    await act("fact-add", "Manual fact added.", async () => {
      const data = await request<{ fact: StagingProfileFactDto }>(
        "/api/stage/profile/facts",
        "POST",
        {
          type: newFactType,
          key: newFactKey.trim(),
          value: newFactValue.trim(),
        },
      );
      setFacts((current) => [data.fact, ...current]);
      setNewFactKey("");
      setNewFactValue("");
    });
  }

  async function decideFact(
    fact: StagingProfileFactDto,
    decision: "confirm" | "edit" | "reject",
    editedValue?: unknown,
  ) {
    const done = decision === "confirm" ? "confirmed" : decision === "edit" ? "edited" : "rejected";
    await act(`fact-${fact.id}`, `Fact ${done}.`, async () => {
      const data = await request<{ fact: StagingProfileFactDto }>(
        `/api/stage/profile/facts/${encodeURIComponent(fact.id)}/decision`,
        "POST",
        decision === "edit" ? { decision, value: editedValue } : { decision },
      );
      setFacts((current) =>
        current.map((item) => (item.id === data.fact.id ? data.fact : item)),
      );
      if (decision === "edit") {
        setEditingFactId(null);
        setEditValue("");
      }
    });
  }

  function beginEdit(fact: StagingProfileFactDto) {
    setEditingFactId(fact.id);
    setEditValue(factText(fact.value));
  }

  async function saveEdit(fact: StagingProfileFactDto) {
    let value: unknown = editValue.trim();
    if (!value) {
      setError("Enter a fact value.");
      return;
    }
    if (Array.isArray(fact.value)) {
      try {
        const parsed = JSON.parse(editValue) as unknown;
        if (
          !Array.isArray(parsed) ||
          !parsed.every((item) => typeof item === "string" && item.trim())
        ) {
          throw new Error("Invalid fact array");
        }
        value = parsed;
      } catch {
        setError("Enter a JSON array of non-empty text values.");
        return;
      }
    }
    await decideFact(fact, "edit", value);
  }

  async function markOnboardingStep(step: number) {
    const completedSteps = Array.from(new Set([...onboarding.completedSteps, step])).sort(
      (left, right) => left - right,
    );
    const currentStep = Math.min(
      ONBOARDING_TOTAL_STEPS,
      Math.max(step + 1, onboarding.currentStep),
    );
    await act(`onboarding-step-${step}`, `Step ${step} saved.`, async () => {
      const data = await request<{ state: StagingOnboardingState }>(
        "/api/stage/onboarding",
        "PUT",
        { currentStep, completedSteps },
      );
      setOnboarding(data.state);
    });
  }

  async function finishOnboarding() {
    await act("onboarding-finish", "Onboarding completed.", async () => {
      const data = await request<{ state: StagingOnboardingState }>(
        "/api/stage/onboarding",
        "POST",
      );
      setOnboarding(data.state);
    });
  }

  async function saveTrack(input: TrackSaveInput) {
    if (input.active && !input.activationConfirmed) {
      setMessage("");
      setError("Confirm that you want to activate this track before saving.");
      return;
    }
    await act(`track-${input.type}`, `${trackLabel(input.type)} track saved.`, async () => {
      const data = await request<{ track: StagingTrackDto }>(
        `/api/stage/tracks/${input.type}`,
        "PUT",
        {
          active: input.active,
          activationConfirmed: input.activationConfirmed,
          preferences: input.preferences,
        },
      );
      setTracks((current) =>
        [...current.filter((item) => item.type !== data.track.type), data.track].sort(
          (left, right) => left.type.localeCompare(right.type),
        ),
      );
    });
  }

  const confirmedFactItems = facts.filter((fact) => fact.status === "confirmed");
  const confirmedFacts = confirmedFactItems.length;
  const activeTracks = tracks.filter((track) => track.active).length;

  return (
    <div className="page-stack">
      {error ? (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="alert alert-success" role="status">
          {message}
        </p>
      ) : null}

      <p role="note" className="small muted">
        <strong>Manual entry only.</strong> Model-assisted extraction is disabled in this
        staging release. Adding, editing, confirming or rejecting facts here does not call
        a model or spend provider credits.
      </p>

      <section className="panel" id="profile">
        <PanelHeader
          title="Profile"
          description="Changes are versioned. If another save changed the profile, this screen asks you to reload."
        />
        <PanelBody>
          <form className="auth-form" onSubmit={saveProfile}>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(14rem, 1fr))",
                gap: "1rem",
              }}
            >
              <div className="field">
                <label className="field-label" htmlFor="stage-profile-display-name">
                  Display name
                </label>
                <input
                  id="stage-profile-display-name"
                  className="field-input"
                  maxLength={120}
                  value={profileForm.displayName}
                  onChange={(event) =>
                    setProfileForm((current) => ({
                      ...current,
                      displayName: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="stage-profile-headline">
                  Headline
                </label>
                <input
                  id="stage-profile-headline"
                  className="field-input"
                  maxLength={160}
                  value={profileForm.headline}
                  onChange={(event) =>
                    setProfileForm((current) => ({
                      ...current,
                      headline: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="stage-profile-location">
                  Location
                </label>
                <input
                  id="stage-profile-location"
                  className="field-input"
                  maxLength={160}
                  value={profileForm.location}
                  onChange={(event) =>
                    setProfileForm((current) => ({
                      ...current,
                      location: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="stage-profile-timezone">
                  Timezone
                </label>
                <input
                  id="stage-profile-timezone"
                  className="field-input"
                  maxLength={80}
                  value={profileForm.timezone}
                  onChange={(event) =>
                    setProfileForm((current) => ({
                      ...current,
                      timezone: event.target.value,
                    }))
                  }
                  required
                />
              </div>
            </div>
            <div className="field">
              <label className="field-label" htmlFor="stage-profile-summary">
                Summary
              </label>
              <textarea
                id="stage-profile-summary"
                className="field-input field-textarea"
                rows={5}
                maxLength={4000}
                value={profileForm.summary}
                onChange={(event) =>
                  setProfileForm((current) => ({ ...current, summary: event.target.value }))
                }
              />
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <input
                type="checkbox"
                checked={profileForm.aiProcessingConsent}
                onChange={(event) =>
                  setProfileForm((current) => ({
                    ...current,
                    aiProcessingConsent: event.target.checked,
                  }))
                }
              />
              Allow the model to process this profile in future enabled batches
            </label>
            <div className="row">
              <Button type="submit" variant="primary" disabled={pending !== null}>
                {pending === "profile" ? "Saving…" : "Save profile"}
              </Button>
            </div>
          </form>
        </PanelBody>
      </section>

      <section className="panel" id="facts">
        <PanelHeader
          title="Profile facts"
          description="Imported facts keep their source, confidence and legacy evidence reference for review."
        />
        <PanelBody>
          <form className="auth-form" onSubmit={addManualFact}>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(11rem, 1fr))",
                gap: "0.75rem",
              }}
            >
              <div className="field">
                <label className="field-label" htmlFor="stage-fact-type">
                  Fact type
                </label>
                <select
                  id="stage-fact-type"
                  className="field-input"
                  value={newFactType}
                  onChange={(event) => setNewFactType(event.target.value)}
                >
                  {[
                    "summary",
                    "skill",
                    "service",
                    "goal",
                    "experience",
                    "education",
                    "rate",
                    "availability",
                  ].map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field-label" htmlFor="stage-fact-key">
                  Label
                </label>
                <input
                  id="stage-fact-key"
                  className="field-input"
                  maxLength={80}
                  value={newFactKey}
                  onChange={(event) => setNewFactKey(event.target.value)}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="stage-fact-value">
                  Value
                </label>
                <input
                  id="stage-fact-value"
                  className="field-input"
                  maxLength={1000}
                  value={newFactValue}
                  onChange={(event) => setNewFactValue(event.target.value)}
                />
              </div>
            </div>
            <div className="row">
              <Button type="submit" variant="primary" disabled={pending !== null}>
                {pending === "fact-add" ? "Adding…" : "Add manual fact"}
              </Button>
            </div>
          </form>

          <hr style={{ margin: "1.25rem 0" }} />
          {facts.length === 0 ? (
            <p className="small muted">No profile facts have been imported or added.</p>
          ) : (
            <ul
              style={{
                listStyle: "none",
                padding: 0,
                margin: 0,
                display: "grid",
                gap: "0.75rem",
              }}
            >
              {facts.map((fact) => (
                <li
                  key={fact.id}
                  data-fact-key={fact.key}
                  style={{
                    border: "1px solid rgba(127, 127, 127, 0.25)",
                    borderRadius: "0.75rem",
                    padding: "1rem",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      gap: "0.5rem",
                      alignItems: "baseline",
                      flexWrap: "wrap",
                    }}
                  >
                    <strong>{fact.key}</strong>
                    <span className="small muted">{fact.type}</span>
                    <span className="small muted">Status: {fact.status}</span>
                  </div>
                  {editingFactId === fact.id ? (
                    <div className="field" style={{ marginTop: "0.75rem" }}>
                      <label
                        className="field-label"
                        htmlFor={`stage-fact-edit-${fact.id}`}
                      >
                        Edit fact value
                      </label>
                      <textarea
                        id={`stage-fact-edit-${fact.id}`}
                        className="field-input field-textarea"
                        rows={Array.isArray(fact.value) ? 4 : 2}
                        value={editValue}
                        onChange={(event) => setEditValue(event.target.value)}
                      />
                      <div className="row">
                        <Button
                          type="button"
                          variant="primary"
                          disabled={pending !== null}
                          onClick={() => void saveEdit(fact)}
                        >
                          Save edit
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={pending !== null}
                          onClick={() => setEditingFactId(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <pre
                        style={{
                          whiteSpace: "pre-wrap",
                          margin: "0.65rem 0",
                          fontFamily: "inherit",
                        }}
                      >
                        {factText(fact.value)}
                      </pre>
                      <p className="small muted" style={{ margin: "0 0 0.65rem" }}>
                        Source: {fact.sourceType} · Confidence: {fact.confidence} ·{" "}
                        {fact.evidenceItemId
                          ? `Evidence linked: ${fact.evidenceItemId}`
                          : fact.legacyEvidenceItemId
                            ? `Legacy evidence reference: ${fact.legacyEvidenceItemId} (not linked in batch 2A)`
                            : "No evidence linked"}
                      </p>
                      <div className="row">
                        {fact.status !== "confirmed" ? (
                          <Button
                            type="button"
                            variant="primary"
                            disabled={pending !== null}
                            onClick={() => void decideFact(fact, "confirm")}
                          >
                            Confirm {fact.key}
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={pending !== null}
                          onClick={() => beginEdit(fact)}
                        >
                          Edit {fact.key}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={pending !== null}
                          onClick={() => void decideFact(fact, "reject")}
                        >
                          Reject {fact.key}
                        </Button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </PanelBody>
      </section>

      <section className="panel" id="confirmed-profile">
        <PanelHeader
          title="Confirmed profile output"
          description="Only confirmed facts are available to downstream matching. Rejected facts remain in the audit list above but are excluded here."
        />
        <PanelBody>
          {confirmedFactItems.length === 0 ? (
            <p className="small muted">
              No confirmed facts yet. Confirm or add a manual fact to build the profile
              output.
            </p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: "1.25rem" }}>
              {confirmedFactItems.map((fact) => (
                <li key={fact.id}>
                  <strong>{fact.key}:</strong> {factText(fact.value)}
                </li>
              ))}
            </ul>
          )}
        </PanelBody>
      </section>

      <section className="panel" id="onboarding">
        <PanelHeader
          title="Onboarding"
          description="Save progress as steps complete. Finishing requires at least one confirmed fact and one active track."
        />
        <PanelBody>
          <p className="small muted">
            Current step: {onboarding.currentStep} of {ONBOARDING_TOTAL_STEPS} · Updated:{" "}
            {onboarding.updatedAt ?? "not yet saved"}
            {onboarding.completedSteps.includes(ONBOARDING_TOTAL_STEPS)
              ? " · Setup complete"
              : ""}
          </p>
          <p className="small muted">
            {confirmedFacts} confirmed fact{confirmedFacts === 1 ? "" : "s"} ·{" "}
            {activeTracks} active track{activeTracks === 1 ? "" : "s"}
          </p>
          <ol
            style={{
              listStyle: "none",
              padding: 0,
              margin: "0.75rem 0",
              display: "grid",
              gap: "0.5rem",
            }}
          >
            {ONBOARDING_LABELS.map((label, index) => {
              const step = index + 1;
              const complete = onboarding.completedSteps.includes(step);
              return (
                <li
                  key={label}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "0.75rem",
                  }}
                >
                  <span>
                    {step}. {label}
                    {onboarding.currentStep === step ? " (current)" : ""}
                  </span>
                  {complete ? (
                    <span className="small muted">Complete</span>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={pending !== null}
                      onClick={() => void markOnboardingStep(step)}
                    >
                      Mark step {step} complete
                    </Button>
                  )}
                </li>
              );
            })}
          </ol>
          {!onboarding.completedSteps.includes(ONBOARDING_TOTAL_STEPS) ? (
            <div className="row">
              <Button
                type="button"
                variant="primary"
                disabled={pending !== null}
                onClick={() => void finishOnboarding()}
              >
                {pending === "onboarding-finish" ? "Finishing…" : "Finish onboarding"}
              </Button>
            </div>
          ) : null}
          <details style={{ marginTop: "0.75rem" }}>
            <summary>Saved onboarding draft</summary>
            <pre style={{ whiteSpace: "pre-wrap" }}>
              {JSON.stringify(onboarding.draft, null, 2)}
            </pre>
          </details>
        </PanelBody>
      </section>

      <section className="panel" id="tracks">
        <PanelHeader
          title="Discovery tracks"
          description="Career, client and project preferences are editable here. Any imported growth track is preserved and listed."
        />
        <PanelBody>
          {tracks.length === 0 ? (
            <p className="small muted">No tracks have been imported yet.</p>
          ) : (
            <ul
              style={{
                listStyle: "none",
                padding: 0,
                margin: "0 0 1rem",
                display: "grid",
                gap: "0.5rem",
              }}
            >
              {tracks.map((track) => (
                <li key={track.id}>
                  <details>
                    <summary>
                      {trackLabel(track.type)} track —{" "}
                      {track.active ? "active" : "inactive"}
                    </summary>
                    <pre style={{ whiteSpace: "pre-wrap" }}>
                      {JSON.stringify(track.preferences, null, 2)}
                    </pre>
                  </details>
                </li>
              ))}
            </ul>
          )}
          <div style={{ display: "grid", gap: "1rem" }}>
            {EDITABLE_TRACK_TYPES.map((type) => {
              const track = tracks.find((item) => item.type === type) ?? null;
              return (
                <TrackEditor
                  key={`${type}:${track?.updatedAt ?? "new"}`}
                  type={type}
                  track={track}
                  busy={pending !== null}
                  onSave={saveTrack}
                  onError={(nextError) => {
                    setMessage("");
                    setError(nextError);
                  }}
                />
              );
            })}
          </div>
        </PanelBody>
      </section>
    </div>
  );
}
