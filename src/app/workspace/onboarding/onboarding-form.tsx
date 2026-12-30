"use client";
import { useState } from "react";

export default function OnboardingPage() {
  const [summary, setSummary] = useState("");
  const [trackType, setTrackType] = useState("career");
  const [status, setStatus] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    let csrfToken = "";
    try {
      const csrfRes = await fetch("/api/auth/csrf");
      if (csrfRes.ok) csrfToken = (await csrfRes.json()).csrfToken;
    } catch {}
    const res = await fetch("/api/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify({ summary, trackType, preferences: {} }),
    });
    setStatus(res.ok ? "Saved" : "Error");
  }

  return (
    <main>
      <h1>Onboarding</h1>
      <form onSubmit={handleSubmit}>
        <label>
          Summary
          <input value={summary} onChange={(e) => setSummary(e.target.value)} />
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
        {status && <p>{status}</p>}
      </form>
    </main>
  );
}
