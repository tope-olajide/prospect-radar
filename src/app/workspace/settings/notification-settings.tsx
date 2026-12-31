"use client";

import { useEffect, useMemo, useState } from "react";
import { Panel, PanelBody, PanelHeader, StatusBadge } from "@/components/ui";
import { ApiRequestError, mutateJson, readJson } from "@/lib/client-api";

type NotificationSettings = {
  email: string | null;
  addressStatus: string;
  addressState: "unset" | "pending" | "verified" | "expired" | "suppressed";
  verifiedAt: string | null;
  consent: boolean;
  consentAt: string | null;
  trackIds: string[];
  minFit: number;
  exclusions: string[];
  cadence: string;
  timezone: string;
  suppressed: boolean;
  suppressionReason: string | null;
  nextDigestAt: string | null;
  lastDigestAt: string | null;
};

type NotificationOverview = {
  settings: NotificationSettings;
  sender: {
    configured: boolean;
    fromAddress: string | null;
    approvedDomain: string | null;
    webhookConfigured: boolean;
    idempotencyForwardingVerified: boolean;
    providerReady: boolean;
    reason: string;
  };
  tracks: Array<{ id: string; type: string; active: boolean }>;
  deliveries: Array<{
    id: string;
    purpose: string;
    status: string;
    statusDetail: string;
    createdAt: string;
    acceptedAt: string | null;
    deliveredAt: string | null;
    items: Array<{ title: string; matchReasons: string[] }>;
  }>;
};

const TRACK_LABEL: Record<string, string> = {
  career: "Career",
  client: "Client Acquisition",
  project: "Projects",
};

const STATE_LABEL: Record<string, string> = {
  unset: "No address",
  pending: "Verification pending",
  verified: "Verified",
  expired: "Verification expired",
  suppressed: "Suppressed",
};

export function NotificationSettingsPanel() {
  const [overview, setOverview] = useState<NotificationOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [email, setEmail] = useState("");
  const [trackIds, setTrackIds] = useState<string[]>([]);
  const [minFit, setMinFit] = useState(60);
  const [exclusions, setExclusions] = useState("");
  const [cadence, setCadence] = useState("immediate");
  const [timezone, setTimezone] = useState("UTC");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function apply(next: NotificationOverview) {
    setOverview(next);
    setEmail(next.settings.email ?? "");
    setTrackIds(next.settings.trackIds);
    setMinFit(next.settings.minFit);
    setExclusions(next.settings.exclusions.join(", "));
    setCadence(next.settings.cadence);
    setTimezone(next.settings.timezone);
  }

  async function refresh() {
    const next = await readJson<NotificationOverview>("/api/notifications");
    apply(next);
  }

  useEffect(() => {
    readJson<NotificationOverview>("/api/notifications")
      .then(apply)
      .catch((caught) => setLoadError(caught instanceof Error ? caught.message : "Notification settings could not be loaded."))
      .finally(() => setLoading(false));
  }, []);

  const selectedLabels = useMemo(
    () =>
      (overview?.tracks ?? [])
        .filter((track) => trackIds.includes(track.id))
        .map((track) => TRACK_LABEL[track.type] ?? track.type),
    [overview, trackIds],
  );

  function preferencePayload(): Record<string, unknown> {
    return {
      trackIds,
      minFit,
      exclusions: exclusions
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean),
      cadence,
      timezone,
    };
  }

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label);
    setMessage("");
    setError("");
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof ApiRequestError || caught instanceof Error ? caught.message : "The request could not be completed.");
    } finally {
      setBusy("");
    }
  }

  const savePreferences = () =>
    run("save", async () => {
      await mutateJson("/api/notifications", "PUT", preferencePayload());
      await refresh();
      setMessage("Notification preferences saved.");
    });

  const requestVerification = () =>
    run("verify", async () => {
      const result = await mutateJson<{ message: string; addressStatus: string }>("/api/notifications/verify", "POST", {
        action: "verify",
        email,
      });
      await refresh();
      setMessage(result.message);
    });

  const enableAlerts = () =>
    run("enable", async () => {
      await mutateJson("/api/notifications", "PUT", { ...preferencePayload(), consent: true });
      await refresh();
      setMessage("Opportunity email alerts are on.");
    });

  const disableAlerts = () =>
    run("disable", async () => {
      await mutateJson("/api/notifications", "PUT", { consent: false });
      await refresh();
      setMessage("Opportunity email alerts are off. Pending emails were canceled.");
    });

  const sendTest = () =>
    run("test", async () => {
      const result = await mutateJson<{ status: string; message: string }>("/api/notifications/test", "POST", {
        action: "send_test",
      });
      await refresh();
      setMessage(result.message);
    });

  if (loading) return <p className="fd-muted-note" role="status">Loading notification settings…</p>;
  if (loadError || !overview) {
    return <p className="alert alert-error" role="alert">{loadError || "Notification settings could not be loaded."}</p>;
  }
  const settings = overview.settings;
  const verified = settings.addressState === "verified";
  const canEnable = verified && !settings.suppressed && trackIds.length > 0;
  const stateTone = settings.suppressed || settings.addressState === "suppressed"
    ? "amber"
    : verified
      ? "cyan"
      : settings.addressState === "expired"
        ? "amber"
        : "neutral";

  return (
    <Panel className="fd-settings-notifications">
      <PanelHeader
        title="Opportunity email alerts"
        description="Optional. In-app Radar stays available whether email is on or off."
        action={<StatusBadge tone={stateTone}>{STATE_LABEL[settings.addressState] ?? settings.addressState}</StatusBadge>}
      />
      <PanelBody>
        <div className="stack">
          <div className="stack-sm">
            <h3>Owner email</h3>
            <label className="field">
              <span className="field-label">Email address</span>
              <input
                className="field-input"
                type="email"
                value={email}
                autoComplete="email"
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <p className="small muted">
              {settings.suppressed
                ? `This address is suppressed: ${settings.suppressionReason ?? "a permanent delivery problem was reported."}`
                : settings.addressState === "expired"
                  ? "The verification link expired. Request a new one to verify this address."
                  : settings.addressState === "pending"
                    ? "A verification email is pending. Open its link to verify the address."
                    : settings.addressState === "verified"
                      ? "This address is verified. Verification alone does not enable alerts."
                      : "Add an address and choose Verify address. This is separate from enabling alerts."}
            </p>
            <div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={requestVerification}
                disabled={busy !== "" || email.trim().length === 0}
              >
                {busy === "verify" ? "Queuing…" : "Verify address"}
              </button>
            </div>
          </div>

          <div className="stack-sm">
            <h3>Alert rules</h3>
            <p className="small muted">Choose tracks independently. Each track keeps its own saved criteria.</p>
            <fieldset style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "0.75rem" }}>
              <legend className="small muted">Alert me about</legend>
              {overview.tracks.length === 0 ? (
                <p className="small muted">No tracks are saved yet.</p>
              ) : (
                <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
                  {overview.tracks.map((track) => (
                    <label className="checkbox-row" key={track.id}>
                      <input
                        type="checkbox"
                        checked={trackIds.includes(track.id)}
                        onChange={(event) =>
                          setTrackIds((current) =>
                            event.target.checked ? [...current, track.id] : current.filter((id) => id !== track.id),
                          )
                        }
                      />
                      {TRACK_LABEL[track.type] ?? track.type}
                      {track.active ? "" : " (inactive)"}
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
            <div className="grid-three" style={{ gap: "0.75rem" }}>
              <label className="field">
                <span className="field-label">Minimum fit (0–100)</span>
                <input
                  className="field-input"
                  type="number"
                  min={0}
                  max={100}
                  value={minFit}
                  onChange={(event) => setMinFit(Number(event.target.value))}
                />
              </label>
              <label className="field">
                <span className="field-label">Cadence</span>
                <select className="field-input" value={cadence} onChange={(event) => setCadence(event.target.value)}>
                  <option value="immediate">Immediate</option>
                  <option value="daily">Daily digest</option>
                  <option value="weekly">Weekly digest</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">Time zone (IANA)</span>
                <input className="field-input" value={timezone} onChange={(event) => setTimezone(event.target.value)} />
              </label>
            </div>
            <label className="field">
              <span className="field-label">Exclude these words <span className="field-optional">(comma separated)</span></span>
              <input className="field-input" value={exclusions} onChange={(event) => setExclusions(event.target.value)} />
            </label>
            <div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={savePreferences} disabled={busy !== ""}>
                {busy === "save" ? "Saving…" : "Save preferences"}
              </button>
            </div>
            <p className="small muted">
              {selectedLabels.length > 0 ? `Selected: ${selectedLabels.join(", ")}` : "No tracks selected."}
              {settings.cadence === "immediate"
                ? " Immediate alerts require a verified address and explicit consent."
                : settings.nextDigestAt
                  ? ` Next digest: ${new Date(settings.nextDigestAt).toLocaleString()}.`
                  : " Digest time is set after preferences are saved."}
            </p>
          </div>

          <div className="stack-sm">
            <h3>Alert consent</h3>
            <p className="small muted">
              {settings.consent
                ? `Alerts are on${settings.consentAt ? ` since ${new Date(settings.consentAt).toLocaleString()}` : ""}.`
                : "Alerts are off. Verifying your address does not turn them on."}
            </p>
            {settings.consent ? (
              <button type="button" className="btn btn-secondary btn-sm" onClick={disableAlerts} disabled={busy !== ""}>
                {busy === "disable" ? "Turning off…" : "Turn off alerts"}
              </button>
            ) : (
              <button type="button" className="btn btn-primary btn-sm" onClick={enableAlerts} disabled={busy !== "" || !canEnable}>
                {busy === "enable" ? "Enabling…" : "Enable alerts"}
              </button>
            )}
            {!settings.consent && !verified ? (
              <p className="small muted">Verify the address first. Verification is not consent.</p>
            ) : null}
            {!settings.consent && verified && trackIds.length === 0 ? (
              <p className="small muted">Select at least one track before enabling alerts.</p>
            ) : null}
          </div>

          <div className="stack-sm">
            <h3>Sender readiness</h3>
            <p className={`notice ${overview.sender.configured ? "notice-success" : "notice-info"}`} style={{ margin: 0 }}>
              {overview.sender.configured
                ? `Sending is configured${overview.sender.fromAddress ? ` from ${overview.sender.fromAddress}` : ""}. Test messages still require your explicit action.`
                : `Email sending is not ready: ${overview.sender.reason}`}
            </p>
            <p className="small muted">
              Provider: Resend. Webhook signing {overview.sender.webhookConfigured ? "configured" : "not configured"}.
              Gateway idempotency forwarding {overview.sender.idempotencyForwardingVerified ? "verified" : "not verified"}.
            </p>
            <div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={sendTest} disabled={busy !== "" || !verified}>
                {busy === "test" ? "Sending…" : "Send test email"}
              </button>
            </div>
            <p className="small muted">The test always uses the stored verified owner address. Success is shown only after the provider accepts it.</p>
          </div>

          <div className="stack-sm">
            <h3>Delivery history</h3>
            {overview.deliveries.length === 0 ? (
              <p className="small muted">No notification emails have been queued yet.</p>
            ) : (
              <div className="stack-sm">
                {overview.deliveries.map((delivery) => (
                  <article key={delivery.id} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "0.75rem" }}>
                    <div className="row-between">
                      <strong>{delivery.purpose}</strong>
                      <StatusBadge tone={delivery.status === "delivered" ? "cyan" : delivery.status === "failed" || delivery.status === "suppressed" ? "amber" : "neutral"}>
                        {delivery.status}
                      </StatusBadge>
                    </div>
                    <p className="small muted" style={{ margin: "0.35rem 0" }}>{delivery.statusDetail}</p>
                    <p className="small" style={{ margin: 0 }}>Created {new Date(delivery.createdAt).toLocaleString()}</p>
                    {delivery.acceptedAt ? <p className="small" style={{ margin: 0 }}>Accepted {new Date(delivery.acceptedAt).toLocaleString()}</p> : null}
                    {delivery.deliveredAt ? <p className="small" style={{ margin: 0 }}>Delivered {new Date(delivery.deliveredAt).toLocaleString()}</p> : null}
                    {delivery.items.map((item, index) => (
                      <div key={`${delivery.id}-${index}`} style={{ marginTop: "0.5rem" }}>
                        <strong>{item.title}</strong>
                        {item.matchReasons.length > 0 ? (
                          <ul className="small" style={{ margin: "0.25rem 0 0 1rem" }}>
                            {item.matchReasons.map((reason) => <li key={reason}>{reason}</li>)}
                          </ul>
                        ) : null}
                      </div>
                    ))}
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
        {message ? <p className="notice notice-success" role="status" style={{ marginTop: "0.75rem" }}>{message}</p> : null}
        {error ? <p className="notice notice-error" role="alert" style={{ marginTop: "0.75rem" }}>{error}</p> : null}
      </PanelBody>
    </Panel>
  );
}
