"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Panel, PanelBody, PanelHeader } from "@/components/ui";
import { formatDateTime } from "@/lib/workspace-format";
import type {
  StagingNotificationItem,
  StagingOutboxDetail,
} from "@/modules/notifications/postgres";
import type { StagingTrackDto } from "@/modules/tracks/postgres";

const DELIVERY_STATUS: Record<string, string> = {
  queued: "Waiting to send",
  sending: "Sending",
  sent: "Sent",
  failed: "Could not send",
  canceled: "Canceled",
  suppressed: "Paused",
  pending: "Waiting to send",
};

const ITEM_STATUS: Record<string, string> = {
  unread: "New",
  queued: "Ready",
  queued_digest: "In next digest",
  sent: "Sent",
  dismissed: "Dismissed",
  read: "Read",
};

const TRACK_LABELS: Record<string, string> = {
  career: "Career",
  job: "Career",
  client: "Client acquisition",
  client_acquisition: "Client acquisition",
  project: "Project discovery",
};

const ADDRESS_STATUS: Record<string, string> = {
  unset: "No email saved",
  pending: "Not verified",
  verified: "Verified",
};

async function fetchCsrfToken(): Promise<string | null> {
  try {
    const response = await fetch("/api/auth/csrf", { cache: "no-store" });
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
  initialItems,
  tracks,
}: {
  initialSettings: PublicSettings;
  initialDeliveries: StagingOutboxDetail[];
  initialItems: StagingNotificationItem[];
  tracks: StagingTrackDto[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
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
      const response = await fetch("/api/notifications", {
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
        router.replace("/login");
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
          title="Opportunity alerts"
          description="Opportunities that pass your alert preferences."
        />
        <PanelBody>
          {initialItems.length === 0 ? (
            <p className="small muted">
              No opportunity alerts yet. They appear when a new opportunity matches
              your preferences.
            </p>
          ) : (
            <div className="stack-sm">
              {initialItems.map((item) => (
                <div key={item.id} className="panel" style={{ padding: "0.75rem" }}>
                  <div className="row-between">
                    <Link href={`/workspace/opportunities/${item.opportunityId}`}>
                      <strong>{item.title}</strong>
                    </Link>
                    <span className="badge">
                      {ITEM_STATUS[item.status] ?? "New"}
                    </span>
                  </div>
                  <div className="small muted">{formatDateTime(item.createdAt)}</div>
                  {item.matchReasons.length > 0 ? (
                    <div className="small">{item.matchReasons.join(" · ")}</div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader
          title="Email alerts"
          description="Email delivery is not connected on this deployment. Nothing will be sent to your inbox yet."
        />
        <PanelBody>
          <p className="small" style={{ marginTop: 0 }}>
            {initialSettings.email
              ? `Saved address: ${initialSettings.email} (${ADDRESS_STATUS[initialSettings.addressStatus] ?? "not verified"}).`
              : "No email address is saved."}{" "}
            In-app alerts above stay available without email.
          </p>
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader
          title="Alert preferences"
          description="Choose which opportunities are worth an alert. These preferences apply to in-app alerts now and to email when it is connected."
        />
        <PanelBody>
          {error ? (
            <p className="alert alert-error" role="alert">{error}</p>
          ) : null}
          {message ? (
            <p className="alert alert-success" role="status">{message}</p>
          ) : null}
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
                Minimum keyword match score (0 to 100)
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
                Companies or terms to leave out (one per line or comma separated)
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
              <legend className="field-label">Opportunity types</legend>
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
                    {TRACK_LABELS[track.type] ?? track.type} {track.active ? "" : "(off)"}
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
              Create opportunity alerts for these types.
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
          title="Email history"
          description="What has happened to each email. Email is not connected on this deployment yet."
        />
        <PanelBody>
          {initialDeliveries.length === 0 ? (
            <p className="small muted">No email attempts yet.</p>
          ) : (
            <div className="stack-sm">
              {initialDeliveries.map((delivery) => (
                <div key={delivery.id} className="panel" style={{ padding: "0.75rem" }}>
                  <div className="row-between">
                    <strong>
                      {delivery.purpose === "alert"
                        ? "Opportunity alert"
                        : delivery.purpose === "digest"
                          ? "Daily digest"
                          : delivery.purpose === "test"
                            ? "Test email"
                            : "Email verification"}
                    </strong>
                    <span className="badge">
                      {delivery.deliveryMode === "mocked"
                        ? "Not sent"
                        : DELIVERY_STATUS[delivery.status] ?? "Updated"}
                    </span>
                  </div>
                  <div className="small muted">
                    Created {formatDateTime(delivery.createdAt)}
                  </div>
                  {delivery.deliveryMode === "mocked" ? (
                    <div className="small">
                      Email delivery was not connected, so this message was not sent.
                    </div>
                  ) : delivery.lastErrorCode ? (
                    <div className="small">
                      The email could not be sent. Try again later.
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
