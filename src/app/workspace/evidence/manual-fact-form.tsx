"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const FACT_TYPES: ReadonlyArray<{ value: string; label: string; example: string }> = [
  { value: "experience", label: "Experience", example: "Led a two-year product redesign" },
  { value: "skill", label: "Skill", example: "User research" },
  { value: "service", label: "Service", example: "Product discovery workshops" },
  { value: "education", label: "Education", example: "BSc, Computer Science" },
  { value: "achievement", label: "Achievement", example: "Grew activation by 18 percent" },
  { value: "certification", label: "Certification", example: "Certified Scrum Product Owner" },
  { value: "availability", label: "Availability", example: "Available from March, two days a week" },
  { value: "rate", label: "Rate", example: "£450 per day" },
  { value: "summary", label: "Summary", example: "Product designer and research lead" },
];

export function ManualFactForm() {
  const router = useRouter();
  const [type, setType] = useState("experience");
  const [label, setLabel] = useState("");
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const selected = FACT_TYPES.find((item) => item.value === type) ?? FACT_TYPES[0];

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (!label.trim() || !value.trim()) {
      setError("Add a short label and a value.");
      return;
    }
    setPending(true);
    setMessage("");
    setError("");
    try {
      const csrfResponse = await fetch("/api/auth/csrf", { cache: "no-store" });
      const csrfData = (await csrfResponse.json().catch(() => ({}))) as {
        csrfToken?: unknown;
      };
      if (!csrfResponse.ok || typeof csrfData.csrfToken !== "string") {
        setError("Your session form expired. Reload and try again.");
        return;
      }
      const response = await fetch("/api/profile/facts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfData.csrfToken,
        },
        body: JSON.stringify({ type, key: label.trim(), value: value.trim() }),
      });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const data = (await response.json().catch(() => null)) as {
        fact?: unknown;
        error?: unknown;
      } | null;
      if (!response.ok || !data?.fact) {
        setError(
          typeof data?.error === "string"
            ? data.error
            : "That fact could not be added. Reload and try again.",
        );
        return;
      }
      setLabel("");
      setValue("");
      setMessage("Added to your profile. It can now be used in matching and preparation.");
      router.refresh();
    } catch {
      setError("Prospect Radar could not be reached. Nothing was added.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={save}>
      <p className="small muted" style={{ margin: 0 }}>
        Add something you want Prospect Radar to know and use. Manual facts are
        confirmed straight away and do not depend on Box or AI.
      </p>
      <div className="field">
        <label className="field-label" htmlFor="manual-fact-type">What are you adding?</label>
        <select
          id="manual-fact-type"
          className="field-input"
          value={type}
          onChange={(event) => setType(event.target.value)}
        >
          {FACT_TYPES.map((item) => (
            <option key={item.value} value={item.value}>{item.label}</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label className="field-label" htmlFor="manual-fact-key">Short label</label>
        <input
          id="manual-fact-key"
          className="field-input"
          value={label}
          maxLength={80}
          placeholder={selected.example.split(" ").slice(0, 3).join(" ")}
          onChange={(event) => setLabel(event.target.value)}
        />
      </div>
      <div className="field">
        <label className="field-label" htmlFor="manual-fact-value">Details</label>
        <textarea
          id="manual-fact-value"
          className="field-input"
          rows={3}
          maxLength={1000}
          value={value}
          placeholder={selected.example}
          onChange={(event) => setValue(event.target.value)}
        />
      </div>
      {message ? <p className="form-success" role="status">{message}</p> : null}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div>
        <button className="btn btn-primary" type="submit" disabled={pending}>
          {pending ? "Adding..." : "Add to profile"}
        </button>
      </div>
    </form>
  );
}
