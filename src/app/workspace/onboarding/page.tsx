"use client";
import { useEffect, useRef, useState } from "react";

type Step = "profile" | "tracks" | "complete";

export default function OnboardingPage() {
  const [step, setStep] = useState<Step>("profile");
  const [summary, setSummary] = useState("");
  const [trackType, setTrackType] = useState("career");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [consent, setConsent] = useState(false);
  const [proposedFacts, setProposedFacts] = useState<Array<{ id: string; status: string; type: string; key: string; value: unknown }>>([]);
  const [profileText, setProfileText] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/onboarding/progress");
        if (res.ok) {
          const data = await res.json();
          if (data.step) setStep(data.step as Step);
          if (data.data?.summary) setSummary(data.data.summary);
          if (data.data?.trackType) setTrackType(data.data.trackType);
        }
      } catch {}
      setLoading(false);
    })();
  }, []);

  async function saveProgress(next: Step, completed = false): Promise<boolean> {
    let csrfToken = "";
    try {
      const csrfRes = await fetch("/api/auth/csrf");
      if (csrfRes.ok) csrfToken = (await csrfRes.json()).csrfToken;
    } catch {}
    const res = await fetch("/api/onboarding/progress", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify({ step: next, data: { summary, trackType }, completed }),
    });
    return res.ok;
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
      body: JSON.stringify({ summary, trackType }),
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
        setProposedFacts((factsData.facts || []).filter((f: { status: string }) => f.status === "proposed"));
      }
      setStatus("Proposed");
    } else {
      setStatus("Error");
    }
  }

  async function handleDecision(id: string, decision: "confirm" | "reject") {
    let csrfToken = "";
    try {
      const csrfRes = await fetch("/api/auth/csrf");
      if (csrfRes.ok) csrfToken = (await csrfRes.json()).csrfToken;
    } catch {}
    const res = await fetch(`/api/profile/facts/${id}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify({ decision }),
    });
    if (res.ok) {
      const factsRes = await fetch("/api/profile");
      if (factsRes.ok) {
        const factsData = await factsRes.json();
        setProposedFacts((factsData.facts || []).filter((f: { status: string }) => f.status === "proposed"));
      }
      setStatus("Saved");
    } else {
      setStatus("Error");
    }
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
      <h1 tabIndex={-1} ref={headingRef}>Onboarding</h1>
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
          </div>
          {proposedFacts.length > 0 && (
            <div>
              <h2>Review proposed facts</h2>
              {proposedFacts.map((f) => (
                <div key={f.id} className="panel" style={{ marginBottom: 8 }}>
                  <p>{f.type}: {String(f.value)}</p>
                  <button type="button" onClick={() => handleDecision(f.id, "confirm")}>Confirm</button>
                  <button type="button" onClick={() => handleDecision(f.id, "reject")}>Reject</button>
                </div>
              ))}
            </div>
          )}
          {status && <p role="status" aria-live="polite">{status}</p>}
        </form>
      )}
      {step === "tracks" && (
        <div>
          <p>Confirm track: {trackType}</p>
          <div role="radiogroup" aria-label="Track selection">
            {["career", "client", "project"].map((t) => (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={trackType === t}
                className={trackType === t ? "track-selected" : ""}
                onClick={() => setTrackType(t)}
              >
                {trackType === t ? "✓ " : ""}{t} {trackType === t ? "(selected)" : ""}
              </button>
            ))}
          </div>
          <button onClick={handleTrackSave}>Activate track</button>
          {status && <p role="status" aria-live="polite">{status}</p>}
        </div>
      )}
      {step === "complete" && <p>Onboarding complete.</p>}
    </main>
  );
}
