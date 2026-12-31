"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Panel, PanelBody, PanelHeader } from "@/components/ui";
import type { StagingOutboxDetail } from "@/modules/notifications/postgres";
import type { StagingTrackDto } from "@/modules/tracks/postgres";

async function fetchCsrfToken(): Promise<string | null> {
  try {
    const response = await fetch("/api/stage/auth/csrf", { cache: "no-store" });
    if (!response.ok) return null;
    const data = (await response.json()) as { csrfToken?: unknown };
    return typeof data.csrfToken === "string" ? data.csrfToken : null;
  } catch {
    return null;
  }
}

type PublicSettings = {
  email: string | null;
  addressStatus: "unset" | "pending" | "verified";
  verifiedAt: string | null;
  consent: boolean;
  consentAt: string | null;
  trackIds: string[];
  minFit: number;
  exclusions: string[];
  cadence: "immediate" | "daily" | "weekly";
  timezone: string;
  suppressed: boolean;
  suppressionReason: string | null;
  nextDigestAt: string | null;
  lastDigestAt: string | null;
};

export function NotificationsWorkbench({
  initialSettings,
  initialDeliveries,
  tracks,
}: {
  initialSettings: PublicSettings;
  initialDeliveries: StagingOutboxDetail[];
  tracks: StagingTrackDto[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [email, setEmail] = useState(initialSettings.email ?? "");
  const [selectedTracks, setSelectedTracks] = useState<string[]>(initialSettings.trackIds);
  const [minFit, setMinFit] = useState(String(initialSettings.minFit));
  const [cadence, setCadence] = useState(initialSettings.cadence);
  const [timezone, setTimezone] = useState(initialSettings.timezone);
  const [exclusions, setExclusions] = useState(initialSettings.exclusions.join("\n"));
  const [consent, setConsent] = useState(initialSettings.consent);

  function toggleTrack(id: string, checked: boolean) {
    setSelectedTracks((current) =>
      checked ? [...new Set([...current, id])] : current.filter((entry) => entry !== id),
    );
  }

  async function postNotification(body: Record<string, unknown>, pendingLabel: string) {
    if (pending) return;
    setPending(pendingLabel);
    setMessage("");
    setError("");
    try {
      const csrfToken = await fetchCsrfToken();
      if (!csrfToken) {
        setError("Unable to start the change. Please reload and try again.");
        return;
      }
      const response = await fetch("/api/stage/notifications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify(body),
      });
      if (response.status === 401) {
        router.replace("/stage/login");
        return;
      }
      const data = (await response.json().catch(() => null)) as
        | { error?: unknown; queuedOutboxId?: unknown; queued?: unknown; reason?: unknown }
        | null;
      if (!response.ok) {
        setError(
          typeof data?.error === "string" ? data.error : "The notification request failed.",
        );
        return;
      }
      if (body.action === "queue-alert") {
        setMessage(
          data?.queued
            ? "Opportunity alert queued."
            : `Alert not queued: ${String(data?.reason ?? "not eligible")}.`,
        );
      } else {
        setMessage("Notification job queued. Run one job from the Jobs page to process it.");
      }
      router.refresh();
    } catch {
      setError("The notification request failed.");
    } finally {
      setPending(null);
    }
  }

  async function handlePreferences(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    const parsedMinFit = Number(minFit);
    if (!Number.isFinite(parsedMinFit) || parsedMinFit < 0 || parsedMinFit > 100) {
      setError("Enter a fit threshold from 0 to 100.");
      return;
    }
    setPending("preferences");
    setMessage("");
    setError("");
    try {
      const csrfToken = await fetchCsrfToken();
      if (!csrfToken) {
        setError("Unable to start the change. Please reload and try again.");
        return;
      }
      const response = await fetch("/api/stage/notifications", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify({
          trackIds: selectedTracks,
          minFit: parsedMinFit,
          cadence,
          timezone: timezone.trim(),
          exclusions: exclusions
            .split(/[\n,]/)
            .map((entry) => entry.trim())
            .filter(Boolean),
          consent,
        }),
      });
      if (response.status === 401) {
        router.replace("/stage/login");
        return;
      }
      const data = (await response.json().catch(() => null)) as
        | { error?: unknown }
        | null;
      if (!response.ok) {
        setError(
          typeof data?.error === "string"
            ? data.error
            : "The notification preferences could not be saved.",
        );
        return;
      }
      setMessage("Notification preferences saved.");
      router.refresh();
    } catch {
      setError("The notification preferences could not be saved.");
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      <Panel>
        <PanelHeader
          title="Owner email address"
          description="Verification and opt-out links use single-use tokens stored only as hashes."
        />
        <PanelBody>
          <p className="small" style={{ marginTop: 0 }}>
            Status: <strong>{initialSettings.addressStatus}</strong>
            {initialSettings.email ? ` - ${initialSettings.email}` : ""}
            {initialSettings.suppressed
              ? ` - suppressed (${initialSettings.suppressionReason ?? "delivery problem"})`
              : ""}
          </p>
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
          <form
            className="auth-form"
            onSubmit={(event) => {
              event.preventDefault();
              void postNotification(
                { action: "request-verification", email },
                "verify",
              );
            }}
          >
            <div className="field">
              <label className="field-label" htmlFor="notification-email">
                Owner email
              </label>
              <input
                id="notification-email"
                className="field-input"
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <div className="row">
              <Button type="submit" variant="primary" disabled={pending !== null}>
                {pending === "verify" ? "Queueing." : "Queue verification email"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={pending !== null || initialSettings.addressStatus !== "verified"}
                onClick={() => void postNotification({ action: "send-test" }, "test")}
              >
                {pending === "test" ? "Queueing." : "Queue test email"}
              </Button>
            </div>
          </form>
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader
          title="Alert preferences"
          description="Verified address, current consent and no suppression are rechecked immediately before each send."
        />
        <PanelBody>
          <form className="auth-form" onSubmit={handlePreferences}>
            <div className="field">
              <label className="field-label" htmlFor="notification-cadence">
                Cadence
              </label>
              <select
                id="notification-cadence"
                className="field-input"
                value={cadence}
                onChange={(event) =>
                  setCadence(event.target.value as "immediate" | "daily" | "weekly")
                }
              >
                <option value="immediate">Immediate</option>
                <option value="daily">Daily digest</option>
                <option value="weekly">Weekly digest</option>
              </select>
            </div>
            <div className="field">
              <label className="field-label" htmlFor="notification-minfit">
                Minimum fit score (0 to 100)
              </label>
              <input
                id="notification-minfit"
                className="field-input"
                type="number"
                min={0}
                max={100}
                value={minFit}
                onChange={(event) => setMinFit(event.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="notification-timezone">
                Time zone
              </label>
              <input
                id="notification-timezone"
                className="field-input"
                value={timezone}
                onChange={(event) => setTimezone(event.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="notification-exclusions">
                Exclusions (one per line or comma separated)
              </label>
              <textarea
                id="notification-exclusions"
                className="field-input"
                rows={3}
                value={exclusions}
                onChange={(event) => setExclusions(event.target.value)}
              />
            </div>
            <fieldset className="field">
              <legend className="field-label">Tracks</legend>
              {tracks.length === 0 ? (
                <p className="small muted">No tracks are saved for this workspace.</p>
              ) : (
                tracks.map((track) => (
                  <label key={track.id} className="small" style={{ display: "block" }}>
                    <input
                      type="checkbox"
                      checked={selectedTracks.includes(track.id)}
                      onChange={(event) => toggleTrack(track.id, event.target.checked)}
                    />{" "}
                    {track.type} {track.active ? "" : "(inactive)"}
                  </label>
                ))
              )}
            </fieldset>
            <label className="small">
              <input
                type="checkbox"
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
              />{" "}
              Enable opportunity emails for the verified owner address.
            </label>
            <div className="row">
              <Button type="submit" variant="primary" disabled={pending !== null}>
                {pending === "preferences" ? "Saving." : "Save preferences"}
              </Button>
            </div>
          </form>
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader
          title="Outbox deliveries"
          description="Live email delivery is disabled unless configured and approved. No provider credential is stored."
        />
        <PanelBody>
          {initialDeliveries.length === 0 ? (
            <p className="small muted">No notification delivery rows exist yet.</p>
          ) : (
            <div className="stack-sm">
              {initialDeliveries.map((delivery) => (
                <div key={delivery.id} className="panel" style={{ padding: "0.75rem" }}>
                  <strong>{delivery.purpose}</strong>{" "}
                  <span className="small muted">{delivery.status}</span>
                  <div className="small muted">
                    Mode: {delivery.deliveryMode ?? "not sent"} - attempts{" "}
                    {delivery.attemptCount} - created{" "}
                    {new Date(delivery.createdAt).toLocaleString()}
                  </div>
                  {delivery.lastErrorCode ? (
                    <div className="small">
                      Last error: {delivery.lastErrorCode}
                      {delivery.lastError ? ` - ${delivery.lastError}` : ""}
                    </div>
                  ) : null}
                  {delivery.providerMessageId ? (
                    <div className="small muted">
                      Delivery reference: {delivery.providerMessageId}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </PanelBody>
      </Panel>
    </>
  );
}
