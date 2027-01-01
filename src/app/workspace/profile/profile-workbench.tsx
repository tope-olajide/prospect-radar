"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Panel, PanelBody, PanelHeader } from "@/components/ui";
import { formatDateTime } from "@/lib/workspace-format";
import type {
  StagingProfileDto,
  StagingProfileFactDto,
} from "@/modules/profile/postgres";

const FACT_TYPE_LABELS: Record<string, string> = {
  summary: "Summary",
  skill: "Skill",
  service: "Service",
  goal: "Goal",
  experience: "Experience",
  education: "Education",
  achievement: "Achievement",
  certification: "Certification",
  rate: "Rate",
  availability: "Availability",
  headline: "Headline",
  language: "Language",
};

function displayFactValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(String).join(", ");
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  return JSON.stringify(value);
}

type ProfileFormState = {
  displayName: string;
  headline: string;
  location: string;
  timezone: string;
  summary: string;
};

function profileFormFromDto(profile: StagingProfileDto): ProfileFormState {
  return {
    displayName: profile.displayName ?? "",
    headline: profile.headline ?? "",
    location: profile.location ?? "",
    timezone: profile.timezone,
    summary: profile.summary ?? "",
  };
}

export function ProfileWorkbench({
  initialProfile,
  initialFacts,
}: {
  initialProfile: StagingProfileDto;
  initialFacts: StagingProfileFactDto[];
}) {
  const router = useRouter();
  const [profile, setProfile] = useState(initialProfile);
  const [form, setForm] = useState<ProfileFormState>(profileFormFromDto(initialProfile));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function update<K extends keyof ProfileFormState>(key: K, value: ProfileFormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.timezone.trim()) {
      setError("Add your time zone before saving.");
      return;
    }
    setSaving(true);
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
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfData.csrfToken,
        },
        body: JSON.stringify({
          displayName: form.displayName.trim() || null,
          headline: form.headline.trim() || null,
          location: form.location.trim() || null,
          timezone: form.timezone.trim(),
          summary: form.summary.trim() || null,
          expectedVersion: profile.updatedAt,
        }),
      });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const data = (await response.json().catch(() => null)) as {
        profile?: StagingProfileDto;
        error?: unknown;
      } | null;
      if (!response.ok || !data?.profile) {
        setError(
          typeof data?.error === "string"
            ? data.error
            : "Your profile could not be saved. Reload and try again.",
        );
        return;
      }
      setProfile(data.profile);
      setForm(profileFormFromDto(data.profile));
      setMessage("Profile saved.");
      router.refresh();
    } catch {
      setError("Prospect Radar could not be reached. Your profile was not saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Panel>
        <PanelHeader
          title="Profile details"
          description="These details describe you across every opportunity type."
        />
        <PanelBody>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          {message ? <p className="form-success" role="status">{message}</p> : null}
          <form className="auth-form" onSubmit={saveProfile}>
            <div className="field">
              <label className="field-label" htmlFor="profile-name">Name</label>
              <input
                id="profile-name"
                className="field-input"
                value={form.displayName}
                onChange={(event) => update("displayName", event.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="profile-headline">
                What you do
              </label>
              <input
                id="profile-headline"
                className="field-input"
                value={form.headline}
                placeholder="e.g. Product designer focused on research and prototypes"
                onChange={(event) => update("headline", event.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="profile-location">Location</label>
              <input
                id="profile-location"
                className="field-input"
                value={form.location}
                onChange={(event) => update("location", event.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="profile-timezone">Time zone</label>
              <input
                id="profile-timezone"
                className="field-input"
                value={form.timezone}
                onChange={(event) => update("timezone", event.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="profile-summary">
                A short summary
              </label>
              <textarea
                id="profile-summary"
                className="field-input"
                rows={5}
                value={form.summary}
                onChange={(event) => update("summary", event.target.value)}
              />
            </div>
            <div className="row">
              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? "Saving..." : "Save profile"}
              </Button>
              <span className="small muted">
                Last saved {formatDateTime(profile.updatedAt)}
              </span>
            </div>
          </form>
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader
          title="What Prospect Radar knows about you"
          description="Confirmed facts from your evidence and manual entries. Only these facts are used in matching and document preparation."
        />
        <PanelBody>
          {initialFacts.length === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>
              No confirmed facts yet. Add your skills, experience and services in
              Evidence, or confirm suggestions from your imported documents.
            </p>
          ) : (
            <ul className="plain-list">
              {initialFacts.map((fact) => (
                <li key={fact.id} className="row-between">
                  <span>
                    <span className="badge">{FACT_TYPE_LABELS[fact.type] ?? fact.type}</span>{" "}
                    <strong>{fact.key}</strong> — {displayFactValue(fact.value)}
                  </span>
                  <Link className="btn" href={`/workspace/evidence#fact-${fact.id}`}>
                    Edit
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader
          title="Evidence and facts"
          description="Facts are only used after you confirm them. Review them and correct anything that is wrong."
        />
        <PanelBody>
          <div className="fd-page-actions">
            <Link className="btn btn-primary" href="/workspace/evidence">
              Review evidence
            </Link>
            <Link className="btn" href="/workspace/growth">
              Opportunity preferences
            </Link>
            <Link className="btn" href="/workspace/onboarding">
              Finish onboarding
            </Link>
          </div>
        </PanelBody>
      </Panel>
    </>
  );
}
