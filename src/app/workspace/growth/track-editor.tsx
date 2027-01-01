"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";
import { TRACK_TYPES } from "@/modules/tracks/schema";

type TrackType = (typeof TRACK_TYPES)[number];
type FieldKind = "text" | "number" | "select" | "list";
type FieldDef = {
  key: string;
  label: string;
  kind: FieldKind;
  placeholder?: string;
  options?: Array<[string, string]>;
};

const COMMON_FIELDS: FieldDef[] = [
  { key: "location", label: "Location", kind: "text", placeholder: "Remote, Lagos, Europe" },
  {
    key: "workMode",
    label: "Work mode",
    kind: "select",
    options: [["flexible", "Flexible"], ["remote", "Remote"], ["hybrid", "Hybrid"], ["onsite", "On-site"]],
  },
  { key: "availability", label: "Availability", kind: "text", placeholder: "e.g. 10 hours/week from next month" },
  { key: "exclusions", label: "Exclusions", kind: "list", placeholder: "Comma separated" },
];

const FIELDS: Record<TrackType, FieldDef[]> = {
  career: [
    ...COMMON_FIELDS,
    { key: "targetRoles", label: "Target roles", kind: "list", placeholder: "Staff Engineer, Engineering Manager" },
    { key: "minCompensation", label: "Minimum compensation", kind: "number", placeholder: "Optional" },
    { key: "currency", label: "Currency", kind: "text", placeholder: "USD" },
  ],
  client: [
    ...COMMON_FIELDS,
    { key: "targetIndustries", label: "Target industries", kind: "list", placeholder: "Fintech, health, education" },
    { key: "customerTypes", label: "Customer types", kind: "list", placeholder: "Seed-stage SaaS, agencies" },
    { key: "services", label: "Services", kind: "list", placeholder: "Research, product design" },
    { key: "rateRange", label: "Rate range", kind: "text", placeholder: "$2k-$8k per engagement" },
    { key: "geography", label: "Geography", kind: "text", placeholder: "North America" },
  ],
  project: [
    ...COMMON_FIELDS,
    { key: "projectTypes", label: "Project types", kind: "list", placeholder: "Discovery sprint, design system" },
    { key: "budgetMin", label: "Minimum budget", kind: "number", placeholder: "Optional" },
    { key: "budgetMax", label: "Maximum budget", kind: "number", placeholder: "Optional" },
    { key: "rate", label: "Rate", kind: "text", placeholder: "Optional" },
    { key: "capacity", label: "Capacity", kind: "text", placeholder: "One project per month" },
  ],
  growth: [
    ...COMMON_FIELDS,
    { key: "targetDomains", label: "Growth domains", kind: "list", placeholder: "AI systems, leadership" },
    { key: "skills", label: "Skills to develop", kind: "list", placeholder: "Public speaking, systems design" },
    { key: "learningGoals", label: "Learning goals", kind: "list", placeholder: "Lead a discovery workshop" },
  ],
};

const COPY: Record<TrackType, { title: string; description: string }> = {
  career: { title: "Career", description: "Roles, working style and the offer that makes a move worthwhile." },
  client: { title: "Client acquisition", description: "The industries, buyers and services that make a good client fit." },
  project: { title: "Project discovery", description: "Project types, budget range and the capacity you can offer." },
  growth: { title: "Learning and growth", description: "The skills and domains you want to develop deliberately." },
};

type TrackInput = {
  type: TrackType;
  active: boolean;
  preferences: unknown;
};

type Fields = Record<TrackType, Record<string, string>>;
type Active = Record<TrackType, boolean>;

const DEFAULTS: Record<string, string> = { workMode: "flexible", currency: "USD" };

function initialFields(tracks: TrackInput[]): Fields {
  return Object.fromEntries(
    TRACK_TYPES.map((type) => {
      const preferences =
        tracks.find((track) => track.type === type)?.preferences &&
        typeof tracks.find((track) => track.type === type)?.preferences === "object"
          ? (tracks.find((track) => track.type === type)?.preferences as Record<string, unknown>)
          : {};
      const values: Record<string, string> = {};
      for (const field of FIELDS[type]) {
        const current = preferences[field.key];
        values[field.key] = Array.isArray(current)
          ? current.filter((value) => typeof value === "string").join(", ")
          : current === undefined || current === null
            ? (DEFAULTS[field.key] ?? "")
            : String(current);
      }
      return [type, values];
    }),
  ) as Fields;
}

function initialActive(tracks: TrackInput[]): Active {
  return Object.fromEntries(
    TRACK_TYPES.map((type) => [type, tracks.find((track) => track.type === type)?.active ?? false]),
  ) as Active;
}

function serialize(type: TrackType, values: Record<string, string>): Record<string, unknown> {
  const preferences: Record<string, unknown> = {};
  for (const field of FIELDS[type]) {
    const raw = values[field.key]?.trim() ?? "";
    if (field.kind === "list") {
      preferences[field.key] = raw ? raw.split(",").map((entry) => entry.trim()).filter(Boolean).slice(0, 30) : [];
    } else if (field.kind === "number") {
      if (raw) preferences[field.key] = Number(raw);
    } else {
      preferences[field.key] = raw;
    }
  }
  return preferences;
}

async function csrfToken(): Promise<string | null> {
  const response = await fetch("/api/auth/csrf", { cache: "no-store" });
  if (!response.ok) return null;
  const data = (await response.json()) as { csrfToken?: unknown };
  return typeof data.csrfToken === "string" ? data.csrfToken : null;
}

export function TrackEditor({ tracks }: { tracks: TrackInput[] }) {
  const router = useRouter();
  const [active, setActive] = useState<Active>(() => initialActive(tracks));
  const [fields, setFields] = useState<Fields>(() => initialFields(tracks));
  const [selected, setSelected] = useState<TrackType>("career");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const definitions = FIELDS[selected];

  function updateField(key: string, value: string) {
    setFields((previous) => ({
      ...previous,
      [selected]: { ...previous[selected], [key]: value },
    }));
  }

  async function save() {
    if (pending) return;
    setPending(true);
    setMessage("");
    setError("");
    try {
      const token = await csrfToken();
      if (!token) {
        setError("The form expired. Reload and try again.");
        return;
      }
      const body = {
        active: active[selected],
        activationConfirmed: active[selected],
        preferences: serialize(selected, fields[selected]),
      };
      const response = await fetch(`/api/tracks/${selected}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
      if (!response.ok) {
        setError(typeof data?.error === "string" ? data.error : "Unable to save this track.");
        return;
      }
      setMessage(
        selected === "growth"
          ? "Learning and growth preferences saved."
          : `${COPY[selected].title} preferences saved. Future discoveries will use them.`,
      );
      router.refresh();
    } catch {
      setError("Unable to save this track.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="pg-track-layout">
      <div className="pg-track-tabs" role="tablist" aria-label="Tracks">
        {TRACK_TYPES.map((type) => (
          <button
            key={type}
            type="button"
            role="tab"
            aria-selected={selected === type}
            className={`pg-track-tab${selected === type ? " is-selected" : ""}`}
            onClick={() => { setSelected(type); setMessage(""); setError(""); }}
          >
            <strong>{COPY[type].title}</strong>
            <span className="muted small">{active[type] ? "Active" : "Paused"}</span>
          </button>
        ))}
      </div>

      <section className="panel" aria-labelledby="track-heading">
        <div className="panel-header">
          <div>
            <p className="eyebrow">Track preferences</p>
            <h2 id="track-heading">{COPY[selected].title}</h2>
            <p className="muted small">{COPY[selected].description}</p>
          </div>
          <label className="pg-switch-row">
            <input
              type="checkbox"
              checked={active[selected]}
              onChange={(event) => setActive((previous) => ({ ...previous, [selected]: event.target.checked }))}
            />
            <span>{active[selected] ? "Active" : "Paused"}</span>
          </label>
        </div>
        <div className="panel-body stack-sm">
          <div className="fd-form-grid pg-track-form-grid">
            {definitions.map((field) => (
              <label className="fd-control" key={field.key}>
                <span>{field.label}</span>
                {field.kind === "select" ? (
                  <select value={fields[selected][field.key] ?? ""} onChange={(event) => updateField(field.key, event.target.value)}>
                    {field.options?.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                ) : (
                  <input
                    type={field.kind === "number" ? "number" : "text"}
                    min={field.kind === "number" ? 0 : undefined}
                    value={fields[selected][field.key] ?? ""}
                    placeholder={field.placeholder}
                    onChange={(event) => updateField(field.key, event.target.value)}
                  />
                )}
              </label>
            ))}
          </div>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          {message ? <p className="form-success" role="status">{message}</p> : null}
          <div className="fd-page-actions">
            <button className="btn btn-primary" type="button" onClick={() => void save()} disabled={pending}>
              <Save size={16} aria-hidden="true" />
              {pending ? "Saving..." : `Save ${COPY[selected].title.toLowerCase()}`}
            </button>
          </div>
          <p className="muted small">
            Turning a track on allows it to be used for discovery. Career, client and
            project tracks feed the radar; learning and growth stays as your own
            development direction.
          </p>
        </div>
      </section>
    </div>
  );
}
