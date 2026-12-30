"use client";

import { Button, StatusBadge } from "@/components/ui";
import type { TrackForm, TrackType } from "./types";

const COPY: Record<TrackType, { title: string; description: string }> = {
  career: {
    title: "Career",
    description: "Roles you want to pursue, where you can work and what matters in an offer.",
  },
  client: {
    title: "Client Acquisition",
    description: "The industries, buyers and services that make a good client fit.",
  },
  project: {
    title: "Projects",
    description: "Project types, budget range and the capacity you can realistically offer.",
  },
};

const TRACK_TYPES: TrackType[] = ["career", "client", "project"];

function Field({
  id,
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  error,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: "text" | "number";
  error?: string;
}) {
  const errorId = `${id}-error`;
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="field-input"
        type={type}
        min={type === "number" ? 0 : undefined}
        value={value}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? (
        <p id={errorId} className="field-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Select({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: TrackForm["workMode"];
  onChange: (value: TrackForm["workMode"]) => void;
}) {
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="field-input"
        value={value}
        onChange={(event) =>
          onChange(event.target.value as TrackForm["workMode"])
        }
      >
        <option value="flexible">Flexible</option>
        <option value="remote">Remote</option>
        <option value="hybrid">Hybrid</option>
        <option value="onsite">On-site</option>
      </select>
    </div>
  );
}

export function TrackCards({
  forms,
  activeByType,
  pendingType,
  savedMessage,
  fieldErrors,
  onFormChange,
  onSave,
}: {
  forms: Record<TrackType, TrackForm>;
  activeByType: Record<TrackType, boolean>;
  pendingType: TrackType | null;
  savedMessage: Partial<Record<TrackType, string>>;
  fieldErrors: Partial<Record<TrackType, Partial<Record<keyof TrackForm, string>>>>;
  onFormChange: (type: TrackType, form: TrackForm) => void;
  onSave: (type: TrackType) => void;
}) {
  return (
    <div className="stack">
      {TRACK_TYPES.map((type) => {
        const form = forms[type];
        const copy = COPY[type];
        const pending = pendingType === type;
        const errors = fieldErrors[type] ?? {};
        const update = (patch: Partial<TrackForm>) =>
          onFormChange(type, { ...form, ...patch });
        return (
          <article className="track-card" key={type}>
            <div className="row-between">
              <div>
                <h3>{copy.title}</h3>
                <p className="small muted">{copy.description}</p>
              </div>
              <StatusBadge tone={activeByType[type] ? "cyan" : "neutral"}>
                {activeByType[type] ? "Active" : "Paused"}
              </StatusBadge>
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(event) => update({ active: event.target.checked })}
              />
              <span>
                Activate {copy.title} discovery
                <span className="small muted">
                  {" "}
                  — I confirm this track can be used to find opportunities.
                </span>
              </span>
            </label>

            <div className="form-grid">
              <Field
                id={`${type}-location`}
                label="Location"
                value={form.location}
                onChange={(location) => update({ location })}
                placeholder="e.g. Remote, Lagos, Europe"
              />
              <Select
                id={`${type}-work-mode`}
                label="Work mode"
                value={form.workMode}
                onChange={(workMode) => update({ workMode })}
              />
              <Field
                id={`${type}-availability`}
                label="Availability"
                value={form.availability}
                onChange={(availability) => update({ availability })}
                placeholder="e.g. 10 hours/week from next month"
              />
              <Field
                id={`${type}-exclusions`}
                label="Exclusions"
                value={form.exclusions}
                onChange={(exclusions) => update({ exclusions })}
                placeholder="Comma separated"
              />
            </div>

            {type === "career" ? (
              <div className="form-grid">
                <Field
                  id="career-roles"
                  label="Target roles"
                  value={form.targetRoles}
                  onChange={(targetRoles) => update({ targetRoles })}
                  placeholder="e.g. Staff Engineer, Engineering Manager"
                />
                <Field
                  id="career-min-comp"
                  label="Minimum compensation"
                  type="number"
                  value={form.minCompensation}
                  onChange={(minCompensation) => update({ minCompensation })}
                  placeholder="Optional"
                  error={errors.minCompensation}
                />
                <Field
                  id="career-currency"
                  label="Currency"
                  value={form.currency}
                  onChange={(currency) => update({ currency })}
                  placeholder="USD"
                />
              </div>
            ) : null}

            {type === "client" ? (
              <div className="form-grid">
                <Field
                  id="client-industries"
                  label="Target industries"
                  value={form.targetIndustries}
                  onChange={(targetIndustries) => update({ targetIndustries })}
                  placeholder="Comma separated"
                />
                <Field
                  id="client-customer-types"
                  label="Customer types"
                  value={form.customerTypes}
                  onChange={(customerTypes) => update({ customerTypes })}
                  placeholder="e.g. Seed-stage SaaS"
                />
                <Field
                  id="client-services"
                  label="Services"
                  value={form.services}
                  onChange={(services) => update({ services })}
                  placeholder="Comma separated"
                />
                <Field
                  id="client-rate-range"
                  label="Rate range"
                  value={form.rateRange}
                  onChange={(rateRange) => update({ rateRange })}
                  placeholder="e.g. $2k–8k per engagement"
                />
                <Field
                  id="client-geography"
                  label="Geography"
                  value={form.geography}
                  onChange={(geography) => update({ geography })}
                  placeholder="e.g. North America"
                />
              </div>
            ) : null}

            {type === "project" ? (
              <div className="form-grid">
                <Field
                  id="project-types"
                  label="Project types"
                  value={form.projectTypes}
                  onChange={(projectTypes) => update({ projectTypes })}
                  placeholder="Comma separated"
                />
                <Field
                  id="project-budget-min"
                  label="Minimum budget"
                  type="number"
                  value={form.budgetMin}
                  onChange={(budgetMin) => update({ budgetMin })}
                  placeholder="Optional"
                  error={errors.budgetMin}
                />
                <Field
                  id="project-budget-max"
                  label="Maximum budget"
                  type="number"
                  value={form.budgetMax}
                  onChange={(budgetMax) => update({ budgetMax })}
                  placeholder="Optional"
                  error={errors.budgetMax}
                />
                <Field
                  id="project-rate"
                  label="Rate"
                  value={form.rate}
                  onChange={(rate) => update({ rate })}
                  placeholder="Optional"
                />
                <Field
                  id="project-capacity"
                  label="Capacity"
                  value={form.capacity}
                  onChange={(capacity) => update({ capacity })}
                  placeholder="e.g. One project per month"
                />
              </div>
            ) : null}

            <div className="row-between">
              <p className="small muted" role="status">
                {savedMessage[type] ??
                  (form.active
                    ? "Save to make this track available to discovery."
                    : "Pausing keeps these settings.")}
              </p>
              <Button
                variant="secondary"
                size="sm"
                disabled={pending}
                onClick={() => onSave(type)}
              >
                {pending ? "Saving…" : form.active ? `Save ${copy.title}` : `Pause ${copy.title}`}
              </Button>
            </div>
          </article>
        );
      })}
    </div>
  );
}
