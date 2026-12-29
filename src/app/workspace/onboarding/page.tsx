"use client";
import { useEffect, useRef, useState } from "react";

type Step = "profile" | "tracks" | "complete";

export default function OnboardingPage() {
  const [step, setStep] = useState<Step>("profile");
  const [summary, setSummary] = useState("");
  const [trackType, setTrackType] = useState("career");
  const [trackPrefs, setTrackPrefs] = useState<Record<string, { location: string; workMode: string; compensation: string; availability: string; industries: string; exclusions: string }>>({
    career: { location: "", workMode: "remote", compensation: "", availability: "", industries: "", exclusions: "" },
    client: { location: "", workMode: "remote", compensation: "", availability: "", industries: "", exclusions: "" },
    project: { location: "", workMode: "remote", compensation: "", availability: "", industries: "", exclusions: "" },
  });
  const [trackActive, setTrackActive] = useState<Record<string, boolean>>({ career: false, client: false, project: false });
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [consent, setConsent] = useState(false);
  const [proposedFacts, setProposedFacts] = useState<Array<{ id: string; status: string; type: string; key: string; value: unknown }>>([]);
  const [confirmedFacts, setConfirmedFacts] = useState<Array<{ id: string; status: string; type: string; key: string; value: unknown }>>([]);
  const [profileText, setProfileText] = useState("");
  const [editValues, setEditValues] = useState<Record<string, string>>({});
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!loading) headingRef.current?.focus();
  }, [step, loading]);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/onboarding/progress");
        if (res.ok) {
          const data = await res.json();
          if (data.step) setStep(data.step as Step);
          if (data.data?.summary) setSummary(data.data.summary);
          if (data.data?.trackType) setTrackType(data.data.trackType);
          if (data.data?.profileText) setProfileText(data.data.profileText);
        }
      } catch {}
      for (const t of ["career", "client", "project"]) {
        try {
          const tr = await fetch(`/api/tracks/${t}`);
          if (tr.ok) {
            const d = await tr.json();
            if (d.found) {
              const prefs = d.preferences || {};
              setTrackPrefs((prev) => ({ ...prev, [t]: {
                ...prev[t],
                location: typeof prefs.location === "string" ? prefs.location : prev[t].location,
                workMode: typeof prefs.workMode === "string" ? prefs.workMode : prev[t].workMode,
                compensation: typeof prefs.compensation === "string" ? prefs.compensation : prev[t].compensation,
                availability: typeof prefs.availability === "string" ? prefs.availability : prev[t].availability,
                industries: Array.isArray(prefs.industries) ? prefs.industries.join(", ") : (typeof prefs.industries === "string" ? prefs.industries : prev[t].industries),
                exclusions: Array.isArray(prefs.exclusions) ? prefs.exclusions.join(", ") : (typeof prefs.exclusions === "string" ? prefs.exclusions : prev[t].exclusions),
              } }));
              setTrackActive((a) => ({ ...a, [t]: d.active }));
            }
          }
        } catch {}
      }
      setLoading(false);
    })();
  }, []);

  async function saveProgress(next: Step, completed = false): Promise<boolean> {
    let csrfToken = "";
    try {
      const csrfRes = await fetch("/api/auth/csrf");
      if (csrfRes.ok) {
        const j = await csrfRes.json();
        csrfToken = j.csrfToken;
      }
    } catch (e) {
      console.error("csrf fetch failed", e);
    }
    try {
      const res = await fetch("/api/onboarding/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken, "Origin": window.location.origin },
        body: JSON.stringify({ step: next, data: { summary, trackType, profileText }, completed }),
      });
      return res.ok;
    } catch (e) {
      console.error("saveProgress threw", e);
      return false;
    }
  }

  async function handleProfileSubmit(e: React.FormEvent) {
    e.preventDefault();
    let csrfToken = "";
    try {
      const csrfRes = await fetch("/api/auth/csrf");
      if (csrfRes.ok) csrfToken = (await csrfRes.json()).csrfToken;
    } catch {}
    const res = await fetch("/api/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify({ summary, trackType, profileText }),
    });
    if (res.ok) {
      setStatus("Saved");
      const saved = await saveProgress("tracks");
      if (saved) setStep("tracks");
      else setStatus("Error saving progress");
    } else {
      setStatus("Error");
    }
  }

  async function handleManualEntry() {
    let csrfToken = "";
    try {
      const csrfRes = await fetch("/api/auth/csrf");
      if (csrfRes.ok) csrfToken = (await csrfRes.json()).csrfToken;
    } catch {}
    const res = await fetch("/api/profile/proposals", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify({ description: profileText || summary, consent: false }),
    });
    if (res.ok) {
      const factsRes = await fetch("/api/profile");
      if (factsRes.ok) {
        const factsData = await factsRes.json();
        const facts = factsData.facts || [];
        setProposedFacts(facts.filter((f: { status: string }) => f.status === "proposed"));
        setConfirmedFacts(facts.filter((f: { status: string }) => f.status === "confirmed"));
      }
      setStatus("Proposed");
    } else {
      setStatus("Error");
    }
  }

  async function handlePropose() {
    let csrfToken = "";
    try {
      const csrfRes = await fetch("/api/auth/csrf");
      if (csrfRes.ok) csrfToken = (await csrfRes.json()).csrfToken;
    } catch {}
    const res = await fetch("/api/profile/proposals", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify({ description: profileText || summary, consent }),
    });
    if (res.ok) {
      const factsRes = await fetch("/api/profile");
      if (factsRes.ok) {
        const factsData = await factsRes.json();
        const facts = factsData.facts || [];
        setProposedFacts(facts.filter((f: { status: string }) => f.status === "proposed"));
        setConfirmedFacts(facts.filter((f: { status: string }) => f.status === "confirmed"));
      }
      setStatus("Proposed");
    } else {
      setStatus("Error");
    }
  }

  async function handleDecision(id: string, decision: "confirm" | "reject" | "edit", editedValue?: string) {
    let csrfToken = "";
    try {
      const csrfRes = await fetch("/api/auth/csrf");
      if (csrfRes.ok) csrfToken = (await csrfRes.json()).csrfToken;
    } catch {}
    const res = await fetch(`/api/profile/facts/${id}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify({ decision, editedValue }),
    });
    if (!res.ok) console.error("decision failed", res.status, await res.text());
    if (res.ok) {
      const factsRes = await fetch("/api/profile");
      if (factsRes.ok) {
        const factsData = await factsRes.json();
        const facts = factsData.facts || [];
        setProposedFacts(facts.filter((f: { status: string }) => f.status === "proposed"));
        setConfirmedFacts(facts.filter((f: { status: string }) => f.status === "confirmed"));
      }
      setStatus("Saved");
    } else {
      setStatus("Error");
    }
  }

  async function saveTrackPrefs(t: string) {
    let csrfToken = "";
    try {
      const csrfRes = await fetch("/api/auth/csrf");
      if (csrfRes.ok) csrfToken = (await csrfRes.json()).csrfToken;
    } catch {}
    const prefs = trackPrefs[t];
    const res = await fetch(`/api/tracks/${t}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify({ active: trackActive[t], preferences: { ...prefs, industries: prefs.industries ? prefs.industries.split(",").map((s) => s.trim()).filter(Boolean) : [], exclusions: prefs.exclusions ? prefs.exclusions.split(",").map((s) => s.trim()).filter(Boolean) : [] }, activationConfirmed: trackActive[t] }),
    });
    if (res.ok) setStatus("Saved");
    else setStatus("Error");
  }

  async function toggleTrack(t: string, active: boolean) {
    const prev = trackActive[t];
    setTrackActive((a) => ({ ...a, [t]: active }));
    let csrfToken = "";
    try {
      const csrfRes = await fetch("/api/auth/csrf");
      if (csrfRes.ok) csrfToken = (await csrfRes.json()).csrfToken;
    } catch {}
    const res = await fetch(`/api/tracks/${t}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify({ active, preferences: { ...trackPrefs[t], industries: trackPrefs[t].industries ? trackPrefs[t].industries.split(",").map((s) => s.trim()).filter(Boolean) : [], exclusions: trackPrefs[t].exclusions ? trackPrefs[t].exclusions.split(",").map((s) => s.trim()).filter(Boolean) : [] }, activationConfirmed: active }),
    });
    if (!res.ok) {
      setTrackActive((a) => ({ ...a, [t]: prev }));
      setStatus("Error");
      return;
    }
    setStatus("Saved");
  }


  async function handleTrackSave() {
    let csrfToken = "";
    try {
      const csrfRes = await fetch("/api/auth/csrf");
      if (csrfRes.ok) csrfToken = (await csrfRes.json()).csrfToken;
    } catch {}
    const res = await fetch(`/api/tracks/${trackType}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify({ active: true, activationConfirmed: true }),
    });
    if (res.ok) {
      setStatus("Saved");
      const saved2 = await saveProgress("complete", true);
      if (saved2) setStep("complete");
      else setStatus("Error saving progress");
    } else {
      setStatus("Error");
    }
  }

  if (loading) return <main><p>Loading…</p></main>;

  return (
    <main className="step-enter">
      <h1 tabIndex={-1} ref={headingRef}>Onboarding � {step}</h1>
      {step === "profile" && (
        <form onSubmit={handleProfileSubmit}>
          <label>
            Summary
            <input value={summary} onChange={(e) => setSummary(e.target.value)} />
          </label>
          <label>
            Profile details
            <textarea value={profileText} onChange={(e) => setProfileText(e.target.value)} />
          </label>
          <label>
            Track
            <select value={trackType} onChange={(e) => setTrackType(e.target.value)}>
              <option value="career">Career</option>
              <option value="client">Client</option>
              <option value="project">Project</option>
            </select>
          </label>
          <button type="submit">Save</button>
          <div style={{ marginTop: 12 }}>
            <label>
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              I consent to model processing
            </label>
            <button type="button" onClick={handlePropose} disabled={!consent}>Propose facts</button>
            <button type="button" onClick={handleManualEntry}>Manual entry (no consent)</button>
          </div>
          {proposedFacts.length > 0 && (
            <div>
              <h2>Review proposed facts</h2>
              {proposedFacts.map((f) => (
                <div key={f.id} className="panel" style={{ marginBottom: 8 }}>
                  <p>{f.type}: {String(f.value)}</p>
                  <label>
                    Edit value
                    <input aria-label={`Edit value for ${f.type}`} defaultValue={String(f.value)} onChange={(e) => setEditValues((v) => ({ ...v, [f.id]: e.target.value }))} />
                  </label>
                  <button type="button" onClick={() => handleDecision(f.id, "confirm")}>Confirm</button>
                  <button type="button" onClick={() => handleDecision(f.id, "edit", editValues[f.id])}>Edit & confirm</button>
                  <button type="button" onClick={() => handleDecision(f.id, "reject")}>Reject</button>
                </div>
              ))}
            </div>
          )}
          {confirmedFacts.length > 0 && (
            <div>
              <h2>Confirmed facts</h2>
              {confirmedFacts.map((f) => (
                <div key={f.id} className="panel" style={{ marginBottom: 8 }}>
                  <p>{f.type}: {String(f.value)}</p>
                </div>
              ))}
            </div>
          )}
          {status && <p role="status" aria-live="polite">{status}</p>}
        </form>
      )}
      {step === "tracks" && (
        <div>
          <p>Configure your tracks. Activate one to complete onboarding.</p>
          {["career", "client", "project"].map((t) => (
            <div key={t} className="panel" style={{ marginBottom: 12, padding: 12, border: "1px solid #ccc", borderRadius: 8 }}>
              <h3>{t} track {trackActive[t] ? "(active)" : ""}</h3>
              <label>Location<input value={trackPrefs[t].location} onChange={(e) => setTrackPrefs((p) => ({ ...p, [t]: { ...p[t], location: e.target.value } }))} /></label>
              <label>Work mode
                <select value={trackPrefs[t].workMode} onChange={(e) => setTrackPrefs((p) => ({ ...p, [t]: { ...p[t], workMode: e.target.value } }))}>
                  <option value="remote">remote</option>
                  <option value="hybrid">hybrid</option>
                  <option value="onsite">onsite</option>
                </select>
              </label>
              <label>Compensation<input value={trackPrefs[t].compensation} onChange={(e) => setTrackPrefs((p) => ({ ...p, [t]: { ...p[t], compensation: e.target.value } }))} /></label>
              <label>Availability<input value={trackPrefs[t].availability} onChange={(e) => setTrackPrefs((p) => ({ ...p, [t]: { ...p[t], availability: e.target.value } }))} /></label>
              <label>Industries<input value={trackPrefs[t].industries} onChange={(e) => setTrackPrefs((p) => ({ ...p, [t]: { ...p[t], industries: e.target.value } }))} /></label>
              <label>Exclusions<input value={trackPrefs[t].exclusions} onChange={(e) => setTrackPrefs((p) => ({ ...p, [t]: { ...p[t], exclusions: e.target.value } }))} /></label>
              <div style={{ marginTop: 8 }}>
                <button type="button" onClick={() => saveTrackPrefs(t)}>Save settings</button>
                {trackActive[t] ? (
                  <button type="button" onClick={() => toggleTrack(t, false)}>Pause</button>
                ) : (
                  <button type="button" onClick={() => toggleTrack(t, true)}>Activate</button>
                )}
              </div>
            </div>
          ))}
          <button type="button" onClick={async () => {
            const saved2 = await saveProgress("complete", true);
            if (saved2) setStep("complete");
            else setStatus("Error saving progress");
          }}>Complete onboarding</button>
          {status && <p role="status" aria-live="polite">{status}</p>}
        </div>
      )}
      {step === "complete" && <p>Onboarding complete.</p>}
    </main>
  );
}
